/**
 * One mound can be traced more than once within a pass: as the core of a wide footprint and as a
 * part split from it. The pipeline runs this per pass, so a small mound on a large platform stays
 * listed. Two listed rises are the same rise when their
 * footprints share more than half of the smaller one's cells; only the better one is kept.
 */

/** A rise's footprint: its cells sorted, with the bounding box for a quick rejection. */
export interface Footprint {
  cells: Uint32Array;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** A sorted copy of a rise's cells (grid width w), ready for sameRise. */
export function footprint(cells: Uint32Array, w: number): Footprint {
  const sorted = Uint32Array.from(cells).sort();
  let minX = Infinity, maxX = -Infinity;
  for (const i of sorted) {
    const x = i % w;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  const minY = sorted.length ? Math.floor(sorted[0] / w) : 0;
  const maxY = sorted.length ? Math.floor(sorted[sorted.length - 1] / w) : -1;
  return { cells: sorted, minX, maxX, minY, maxY };
}

/** True when the two footprints share more than half of the smaller one's cells. */
export function sameRise(a: Footprint, b: Footprint): boolean {
  if (a.maxX < b.minX || b.maxX < a.minX || a.maxY < b.minY || b.maxY < a.minY) return false;
  const p = a.cells, q = b.cells;
  const need = Math.min(p.length, q.length) / 2;
  let i = 0, j = 0, shared = 0;
  while (i < p.length && j < q.length) {
    if (p[i] === q[j]) { shared++; i++; j++; if (shared > need) return true; }
    else if (p[i] < q[j]) i++;
    else j++;
  }
  return false;
}

/** Keeps one of each set of same rises: the higher score, and on a tie the larger footprint. Order of the rest is kept. */
export function dropDuplicates<T>(items: T[], fp: (t: T) => Footprint, score: (t: T) => number): T[] {
  const order = items.map((_, k) => k).sort((a, b) => score(items[b]) - score(items[a]) || fp(items[b]).cells.length - fp(items[a]).cells.length);
  const kept: number[] = [];
  for (const k of order) if (!kept.some((m) => sameRise(fp(items[m]), fp(items[k])))) kept.push(k);
  const keep = new Set(kept);
  return items.filter((_, k) => keep.has(k));
}
