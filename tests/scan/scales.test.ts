import { boxSums, scalesSeen } from '../../src/scan/scales';
import { findBlobs } from '../../src/scan/blobs';
import { riseHeight } from '../../src/scan/relief';
import { smooth3, type Grid } from '../../src/scan/grid';
import { flat, dome } from './synth';

const seen = (g: Grid) => {
  const s = smooth3(g);
  const rise = riseHeight(s);
  const blobs = findBlobs(s, rise, 0.4, 4, 80, true);
  const sat = boxSums(s);
  return blobs.map((b) => scalesSeen(sat, s, b, rise));
};

test.each([6, 10, 20, 30, 45, 60])('a 1 m dome %i m across is seen at 3 of 3 scales', (d) => {
  const out = seen(dome(flat(400, 400), 200, 200, d / 2, 1));
  expect(out).toEqual([3]);
});

test.each([6, 20, 60])('level ground and gentle rolling ground read 0 of 3 at %i m', (d) => {
  const g = flat(400, 400);
  const s = smooth3(g);
  const sat = boxSums(s);
  // A made-up footprint the size of a rise, on a plane and on long low swells.
  const cells: number[] = [];
  for (let r = 0; r < 400; r++) for (let c = 0; c < 400; c++) if (Math.hypot(c + 0.5 - 200, r + 0.5 - 200) < d / 2) cells.push(r * 400 + c);
  const fake = { cells: Uint32Array.from(cells), heightM: 0, baseM: 0, diameterM: d } as never;
  const zero = new Float32Array(400 * 400);
  expect(scalesSeen(sat, s, fake, zero)).toBe(0);
  const roll = flat(400, 400);
  for (let r = 0; r < 400; r++) for (let c = 0; c < 400; c++) roll.data[r * 400 + c] += r * 0.05 + 0.3 * Math.sin(c / 60) * Math.sin(r / 70);
  const rs = smooth3(roll);
  expect(scalesSeen(boxSums(rs), rs, fake, zero)).toBe(0);
});
