// @vitest-environment node
import { unzlibSync } from 'fflate';
import { raster, encodePng, circle, text, setPx } from '../../mcp/png';

const u32 = (b: Uint8Array, o: number) => new DataView(b.buffer, b.byteOffset).getUint32(o);

describe('encodePng', () => {
  it('writes a valid RGB PNG whose pixels round-trip', () => {
    const r = raster(3, 2, [10, 20, 30]);
    setPx(r, 2, 1, [255, 0, 0]);
    const png = encodePng(r);
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(String.fromCharCode(...png.subarray(12, 16))).toBe('IHDR');
    expect(u32(png, 16)).toBe(3);
    expect(u32(png, 20)).toBe(2);
    const idatLen = u32(png, 33);
    expect(String.fromCharCode(...png.subarray(37, 41))).toBe('IDAT');
    const raw = unzlibSync(png.subarray(41, 41 + idatLen));
    expect(raw.length).toBe((3 * 3 + 1) * 2);
    expect([...raw.subarray(1, 4)]).toEqual([10, 20, 30]);
    expect([...raw.subarray(10 + 1 + 6, 10 + 1 + 9)]).toEqual([255, 0, 0]);
    expect(String.fromCharCode(...png.subarray(png.length - 8, png.length - 4))).toBe('IEND');
  });

  it('draws circles and digits inside the raster only', () => {
    const r = raster(20, 20);
    circle(r, 10, 10, 5, [255, 255, 255]);
    circle(r, 0, 0, 30, [255, 255, 255]);
    text(r, 1, 1, '#12', [200, 0, 0]);
    const lit = r.rgb.filter((v) => v > 0).length;
    expect(lit).toBeGreaterThan(20);
  });
});

test('shrink scales a picture down to fit a longest side and leaves small ones alone', async () => {
  const { shrink, raster: mk } = await import('../../mcp/png');
  const big = mk(400, 200, [200, 100, 50]);
  const s = shrink(big, 100);
  expect([s.w, s.h]).toEqual([100, 50]);
  expect([s.rgb[0], s.rgb[1], s.rgb[2]]).toEqual([200, 100, 50]);
  expect(shrink(mk(80, 40), 100)).toMatchObject({ w: 80, h: 40 });
});
