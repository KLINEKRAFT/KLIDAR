import { sameRise, dropDuplicates, footprint } from '../../src/scan/dedupe';

const W = 100;
/** Sorted cell indices of a w x h block at (x, y) in a 100-wide grid. */
const block = (x: number, y: number, w: number, h: number) => {
  const out: number[] = [];
  for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) out.push(r * W + c);
  return Uint32Array.from(out);
};

test('two footprints are the same rise when more than half of the smaller one is shared', () => {
  const a = footprint(block(10, 10, 10, 10), W); // 100 cells
  const b = footprint(block(14, 10, 10, 10), W); // shares 6 columns: 60 cells
  expect(sameRise(a, b)).toBe(true);
  expect(sameRise(b, a)).toBe(true);
});

test('exactly half shared is not the same rise', () => {
  const a = footprint(block(10, 10, 10, 10), W);
  const b = footprint(block(15, 10, 10, 10), W); // 50 cells shared
  expect(sameRise(a, b)).toBe(false);
});

test('the share is taken of the smaller footprint', () => {
  const big = footprint(block(0, 0, 40, 40), W); // 1600 cells
  const small = footprint(block(30, 30, 20, 4), W); // 80 cells, 40 inside big
  expect(sameRise(big, small)).toBe(false);
  const inside = footprint(block(29, 30, 20, 4), W); // 44 of 80 inside
  expect(sameRise(big, inside)).toBe(true);
});

test('footprints that do not overlap are never the same rise, and cells need not come sorted', () => {
  const a = footprint(block(0, 0, 10, 10).reverse(), W);
  const b = footprint(block(10, 0, 10, 10), W);
  expect(sameRise(a, b)).toBe(false);
  expect(sameRise(a, footprint(block(0, 0, 10, 10), W))).toBe(true);
});

test('dropDuplicates keeps the higher score, and on a tie the larger footprint', () => {
  const items = [
    { name: 'low', score: 50, fp: footprint(block(10, 10, 10, 10), W) },
    { name: 'high', score: 70, fp: footprint(block(12, 10, 10, 10), W) },
    { name: 'apart', score: 40, fp: footprint(block(60, 60, 10, 10), W) },
  ];
  expect(dropDuplicates(items, (i) => i.fp, (i) => i.score).map((i) => i.name).sort()).toEqual(['apart', 'high']);
  const tie = [
    { name: 'small', score: 60, fp: footprint(block(10, 10, 8, 8), W) },
    { name: 'large', score: 60, fp: footprint(block(10, 10, 12, 12), W) },
  ];
  expect(dropDuplicates(tie, (i) => i.fp, (i) => i.score).map((i) => i.name)).toEqual(['large']);
});
