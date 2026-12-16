import { fillNoData, smooth3, type Grid } from './grid.js';
import { localRelief, riseHeight } from './relief.js';
import { findBlobs, splitBlobs, MAX_DIAM_M, type Blob } from './blobs.js';
import { flankSlope, scoreLarge, LARGE_MAX_DIAM_M, LARGE_MIN_RISE_M, LARGE_MIN_SLOPE } from './large.js';
import { domeMatch } from './template.js';
import { flowAccumulation, penalties } from './context.js';
import { burnStreams, linesToUtm } from './nhd.js';
import { scoreBlob, type ScoreComponents } from './score.js';
import { wellsToUtm, type Well, type WellUtm } from './wells.js';
import { pondsToUtm, waterMask } from './ponds.js';
import { roadsToUtm, type Road, type RoadUtm } from './roads.js';
import { findRidges, scoreRidge, distanceToRidge } from './ridges.js';
import { boxSums, scalesSeen } from './scales.js';
import { detrended, planeHeight } from './slope.js';

export type ScanStep = 'fetch' | 'clean' | 'relief' | 'shapes' | 'rank';

/** A known site in the scan's UTM zone. */
export interface KnownPoint { id: string; x: number; y: number; radiusM: number }

export interface ScanCandidate {
  /** UTM centre. */
  x: number;
  y: number;
  /** UTM outline. */
  outline: [number, number][];
  score: number;
  heightM: number;
  diameterM: number;
  evidence: string[];
  alt: string;
  recorded: boolean;
  /** The parts of a small rise's score. Large rises (over 60 m) are scored differently and have none. */
  components?: ScoreComponents;
}

export interface PipelineOptions {
  known?: KnownPoint[];
  signal?: AbortSignal;
  onStep?: (s: ScanStep, pct: number) => void;
  /** Receives the cleaned grid, kept by the worker for candidate detail. */
  onGrid?: (g: Grid) => void;
  /** Lowest score kept; defaults to MIN_SCORE. */
  minScore?: number;
  /** NHD flowlines (lng/lat) burned in as channels beside the D8 flow. */
  streams?: [number, number][][];
  /** State well records (lng/lat), for the well pad check. */
  wells?: Well[];
  /** The same, already in the grid's UTM zone. */
  wellsUtm?: WellUtm[];
  /** USGS NHD lake, pond and reservoir outlines (lng/lat rings); pond surfaces are also found in the lidar. */
  ponds?: [number, number][][];
  /** Mapped roads (lng/lat lines) for the roadside check. */
  roads?: Road[];
  /** The same, already in the grid's UTM metres. */
  roadsUtm?: RoadUtm[];
  /** Most candidates returned; defaults to MAX_CANDIDATES, the phone's list. Whole-tile scans ask for more. */
  maxCandidates?: number;
}

/** Bump when scoring weights or thresholds change, so sightings can be compared. */
export const ENGINE_VERSION = '0.11.0';

/** Fixed relief radii, read by the penalties. "Seen at scales" uses radii tied to each rise's size (scales.ts). */
export const RELIEF_RADII = [5, 15, 36] as const;
export { PERSIST_M } from './scales.js';
export const MIN_SCORE = 30;
export const MAX_CANDIDATES = 20;
/** Most large rises (over 60 m) added to a scan's list. Five cut off real platform mounds at Moundville, where one scan holds more than that. */
export const MAX_LARGE = 12;
/** Lowest peak height that becomes a candidate (target is 0.5 to 4 m). */
export const MIN_RISE_M = 0.4;
/** Lowest rise counted as a neighbour by the pimple mound crowd check. */
export const FIELD_RISE_M = 0.25;
/** Largest water surface the ridge pass's bank check looks for: a river, not just a pond. Asked for only when a ridge has passed every other check. */
const OPEN_WATER_MAX_M2 = 1e9;
/** A small rise this near a ridge (plus half its own width, up to a quarter of its diameter) is a piece of that ridge, not a possibility of its own. */
export const RIDGE_CLAIM_M = 10;
/** Most the ring round a rise may depart from its fitted plane (root mean square) for the plane height to be used. */
export const RING_FIT_M = 0.1;
/** How much taller the detrended trace must read a rise before its reading replaces the first trace's. */
export const SECOND_TALLER_M = 0.1;
/** Share of a footprint allowed to sit on filled no-data. */
const MAX_NODATA_SHARE = 0.1;
/** Rises within this many cells of the scan edge are cut off by it (the border itself always reads as zero rise). */
export const EDGE_MARGIN = 3;

/**
 * The same rise is often traced twice: whole, and as the core the split pass finds inside it,
 * at two slightly different sizes. A rise whose centre lies inside the smaller one's own radius
 * of a better-scored rise from the same pass is that rise again, so only the better reading is kept.
 * Rises from different passes are never merged: a small mound standing on a large platform is a
 * mound of its own. The list must already be sorted best first.
 */
export function dropRepeats<T extends { x: number; y: number; diameterM: number }>(sorted: T[]): T[] {
  const kept: T[] = [];
  for (const c of sorted) {
    if (kept.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < Math.min(k.diameterM, c.diameterM) / 2)) continue;
    kept.push(c);
  }
  return kept;
}

/** A footprint's cells, sorted, for comparing two footprints by walking both lists. */
export function sortedCells(cells: Uint32Array): Uint32Array {
  return Uint32Array.from(cells).sort();
}

/** How many cells two sorted footprints share. */
export function sharedCells(a: Uint32Array, b: Uint32Array): number {
  let i = 0, j = 0, n = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { n++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
  }
  return n;
}

/**
 * Keep one listing per rise: footprints sharing more than half of the smaller one's cells are the
 * same rise, and the better score stays (on a tie, the larger footprint). Returns the kept items,
 * best first.
 */
export function dropOverlaps<T extends { score: number; cells: Uint32Array }>(items: T[]): T[] {
  const sorted = [...items].sort((a, b) => b.score - a.score || b.cells.length - a.cells.length);
  const kept: T[] = [];
  for (const c of sorted) if (!kept.some((k) => sameRise(k.cells, c.cells))) kept.push(c);
  return kept;
}

/** A large footprint up to this many times a small one's area can be the same rise traced at two sizes. */
export const ACROSS_MAX_RATIO = 2;

/**
 * The same, across the small and large lists, but only between footprints of similar size. A small
 * mound standing on a large platform shares all its cells with the platform and is still a mound of
 * its own (engine 0.10.3), so a pair more than ACROSS_MAX_RATIO apart in area is never merged.
 */
export function dropAcross<T extends { score: number; cells: Uint32Array }>(small: T[], big: T[]): [T[], T[]] {
  const same = (a: T, b: T) => Math.max(a.cells.length, b.cells.length) <= ACROSS_MAX_RATIO * Math.min(a.cells.length, b.cells.length) && sameRise(a.cells, b.cells);
  const better = (a: T, b: T) => a.score > b.score || (a.score === b.score && a.cells.length >= b.cells.length);
  return [
    small.filter((s) => !big.some((b) => same(s, b) && better(b, s))),
    big.filter((b) => !small.some((s) => same(s, b) && better(s, b))),
  ];
}

/** Two footprints are one rise when they share more than half of the smaller one's cells. */
export const sameRise = (a: Uint32Array, b: Uint32Array) => sharedCells(a, b) > Math.min(a.length, b.length) / 2;

const abortError = () => Object.assign(new Error('Scan aborted'), { name: 'AbortError' });

/** Run the whole scan on one elevation grid. */
export function runPipeline(input: Grid, opts: PipelineOptions = {}): ScanCandidate[] {
  const { signal, onStep = () => {}, known = [], onGrid, minScore = MIN_SCORE, streams = [] } = opts;
  const wells = [...(opts.wellsUtm ?? []), ...wellsToUtm(opts.wells ?? [], input.zone)];
  const roads = [...(opts.roadsUtm ?? []), ...roadsToUtm(opts.roads ?? [], input.zone)];
  const check = () => { if (signal?.aborted) throw abortError(); };
  check();

  onStep('clean', 0);
  const nodata = new Uint8Array(input.data.length);
  for (let i = 0; i < nodata.length; i++) if (Number.isNaN(input.data[i])) nodata[i] = 1;
  // Pond surfaces are read from the raw grid: smoothing and filling would blur them into fields.
  const water = { mask: waterMask(input), ponds: pondsToUtm(opts.ponds ?? [], input.zone) };
  const g = smooth3(fillNoData(input));
  onGrid?.(g);
  check();

  onStep('relief', 20);
  const reliefs = RELIEF_RADII.map((r) => localRelief(g, r));
  const rise = riseHeight(g);
  check();

  onStep('shapes', 55);
  const whole = (b: Blob) => {
    let bad = 0, edge = false;
    for (const i of b.cells) {
      bad += nodata[i];
      const y = (i / g.w) | 0, x = i - y * g.w;
      if (x < EDGE_MARGIN || y < EDGE_MARGIN || x >= g.w - EDGE_MARGIN || y >= g.h - EDGE_MARGIN) edge = true;
    }
    // Rises cut by the scan edge are unmeasurable; pan to see them whole.
    return !edge && bad / b.cells.length <= MAX_NODATA_SHARE;
  };
  // Mounds standing on shared ground are traced as one wide rise; the parts are judged on their own too.
  const blobs = [...findBlobs(g, rise, MIN_RISE_M, undefined, undefined, true), ...splitBlobs(g, rise, MIN_RISE_M)].filter(whole);
  // Large mounds on shared raised ground are traced as one rise over the size limit, so the large pass
  // takes the core of a spread footprint and the parts of a joined one, as the small pass does.
  const large = [...findBlobs(g, rise, LARGE_MIN_RISE_M, MAX_DIAM_M, LARGE_MAX_DIAM_M, true), ...splitBlobs(g, rise, LARGE_MIN_RISE_M, MAX_DIAM_M, LARGE_MAX_DIAM_M)].filter(whole);
  // A rise on a slope never closes in flipped terrain, so it is traced again on ground with the trend
  // taken out. These rises only add what the first trace missed or cut short; repeats go below.
  const flatGround = detrended(g);
  const onSlope = findBlobs(flatGround.ground, flatGround.rise, MIN_RISE_M, undefined, undefined, true).filter(whole);
  const field = findBlobs(g, rise, FIELD_RISE_M);
  // Long winding ridges (effigies) are found on their own; the pieces of one are not scored as domes.
  const ridges = findRidges(g, roads, () => waterMask(input, { maxM2: OPEN_WATER_MAX_M2 }));
  const claimed = (b: Blob) => ridges.some((r) => distanceToRidge(b.cx, b.cy, r) <= RIDGE_CLAIM_M + b.diameterM / 2);
  const flow = flowAccumulation(g);
  if (streams.length) burnStreams(flow, g, linesToUtm(streams, g.zone));
  check();

  onStep('rank', 85);
  const sums = boxSums(g);
  // Every small rise is measured above the ground round it. The scales are read first, on the
  // raster the rise was traced from, because its core is defined there.
  /** b carries the height used for the score; orig is the rise as traced, which the look-alike checks read as before 0.11.0. */
  type Traced = { b: Blob; orig: Blob; persistence: number; cells: Uint32Array };
  // The plane is trusted only where the ground round the rise really is a plane. Beside a bank, a
  // pit or broken ground the ring is uneven and a plane through it reads the rise far too tall (a
  // 0.6 m rise on a river bank read 2.9 m), so there the traced height stands.
  const measured = (b: Blob, src: Float32Array, firstTrace: boolean): Traced | null => {
    const persistence = scalesSeen(sums, g, b, src);
    const p = planeHeight(g, b, src);
    const fits = p !== null && p.ringRmsM <= RING_FIT_M;
    // A first-trace rise never reads lower than its traced height, so no rise listed before 0.11.0
    // loses height marks; on a slope the plane reads it taller and it gains them. A second-trace
    // rise has no other height, so without a good plane it is not listed.
    if (!firstTrace && !fits) return null;
    const heightM = !fits ? b.heightM : firstTrace ? Math.max(p.heightM, b.heightM) : p.heightM;
    return { b: heightM === b.heightM ? b : { ...b, heightM }, orig: b, persistence, cells: sortedCells(b.cells) };
  };
  const first = blobs.map((b) => measured(b, rise, true)!);
  const firstBlobs = first.map((t) => t.orig);
  // A rise found only on detrended ground must still stand MIN_RISE_M clear of the ground round it.
  // It replaces a first-trace reading of the same rise only where it reads the rise taller: that is
  // the slope case it is for. Where the first trace reads it as tall or taller (a rise in its own
  // ditch is measured from the ditch floor by both), the first reading stands, so a dip round a rise
  // still never adds to its score.
  const second = onSlope.map((b) => measured(b, flatGround.rise, false)).filter((t): t is Traced => t !== null && t.b.heightM >= MIN_RISE_M
    && !first.some((f) => f.b.heightM >= t.b.heightM - SECOND_TALLER_M && sameRise(f.cells, t.cells)));
  const out: (ScanCandidate & { cells: Uint32Array })[] = [];
  for (const t of [...first, ...second]) {
    const b = t.b;
    if (claimed(b)) continue;
    // Neighbour checks read the first trace only. A second-trace rise leaves out the first-trace
    // copies of itself, so a rise found twice is never its own neighbour.
    // The look-alike checks (pimple field, hollow, tree throw, pad beside) read the rise as traced, as
    // they did before 0.11.0: on the benchmark, plane heights made neighbours look more alike and a
    // 2.5 m platform mound was taken for a pimple mound field. Only the height marks use the new height.
    const all = first.includes(t) ? firstBlobs : first.filter((o) => !sameRise(o.cells, t.cells)).map((o) => o.orig);
    const { score, evidence, alt, components } = scoreBlob(b, t.persistence, domeMatch(g, b), penalties(g, t.orig, all, flow, wells, water, field, roads, { r15: reliefs[1], r36: reliefs[2] }));
    if (score < minScore) continue;
    const recorded = known.some((k) => Math.hypot(k.x - b.cx, k.y - b.cy) <= k.radiusM + b.diameterM / 2);
    out.push({ x: b.cx, y: b.cy, outline: b.outline, score, heightM: b.heightM, diameterM: b.diameterM, evidence, alt, recorded, components, cells: t.cells });
  }
  out.sort((a, b) => b.score - a.score);
  // Large rises are few and are judged on their own scale, so they are added after the cut
  // and never take a small rise's place in the list.
  const big: (ScanCandidate & { cells: Uint32Array })[] = [];
  for (const b of large) {
    if (claimed(b)) continue;
    const slope = flankSlope(g, rise, b);
    if (slope < LARGE_MIN_SLOPE) continue;
    const { score, evidence, alt, components } = scoreLarge(b, slope, domeMatch(g, b), penalties(g, b, large, flow, wells, water, []));
    if (score < minScore) continue;
    const recorded = known.some((k) => Math.hypot(k.x - b.cx, k.y - b.cy) <= k.radiusM + b.diameterM / 2);
    big.push({ x: b.cx, y: b.cy, outline: b.outline, score, heightM: b.heightM, diameterM: b.diameterM, evidence, alt, recorded, components, cells: sortedCells(b.cells) });
  }
  big.sort((a, b) => b.score - a.score);
  // A ridge is judged on its length and bends, and like a large rise never takes a small rise's place.
  const winding: ScanCandidate[] = [];
  for (const r of ridges) {
    const { score, evidence, alt } = scoreRidge(r);
    if (score < minScore) continue;
    const recorded = known.some((k) => distanceToRidge(k.x, k.y, r) <= k.radiusM + r.widthM);
    winding.push({ x: r.cx, y: r.cy, outline: r.outline, score, heightM: r.reliefM, diameterM: r.lengthM, evidence, alt, recorded });
  }
  onStep('rank', 100);
  // One listing per rise: within each pass by centre (dropRepeats) and by shared footprint, then
  // across the two passes for rises traced at similar sizes. All before the lists are cut to length,
  // so a copy never takes a place.
  const [small, large2] = dropAcross(dropOverlaps(dropRepeats(out)), dropOverlaps(dropRepeats(big)));
  const bare = (c: ScanCandidate & { cells: Uint32Array }): ScanCandidate => { const { cells: _cells, ...rest } = c; return rest; };
  return [...small.slice(0, opts.maxCandidates ?? MAX_CANDIDATES).map(bare), ...large2.slice(0, MAX_LARGE).map(bare), ...winding].sort((a, b) => b.score - a.score);
}
