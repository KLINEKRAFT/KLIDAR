import { fillNoData, smooth3, type Grid } from './grid.js';
import { riseHeight } from './relief.js';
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
import { dropDuplicates, footprint, sameRise, type Footprint } from './dedupe.js';
import { coreCells, integralImage, planeHeight, reliefFrom, scalesSeen } from './scales.js';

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
export const ENGINE_VERSION = '0.10.1';

/** Fixed relief radii the penalties read (the crowd and hollow checks). "Seen at scales" uses radii tied to each rise's size (scales.ts). */
export const RELIEF_RADII = [15, 36] as const;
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
/** Box radius of the ground mean taken away for the second, slope-proof trace. */
export const DETREND_M = 50;
/** Share of a footprint allowed to sit on filled no-data. */
const MAX_NODATA_SHARE = 0.1;
/** Rises within this many cells of the scan edge are cut off by it (the border itself always reads as zero rise). */
export const EDGE_MARGIN = 3;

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
  // One integral image serves every box mean: the penalties' relief, the slope-proof trace and the scales.
  const integral = integralImage(g);
  const [r15, r36] = RELIEF_RADII.map((r) => reliefFrom(g, integral, r));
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
  const traced = [...findBlobs(g, rise, MIN_RISE_M, undefined, undefined, true), ...splitBlobs(g, rise, MIN_RISE_M)].filter(whole);
  // On a slope a mound's uphill side meets the hillside above its top, so the first trace sees only
  // a sliver of it or none. A second trace on the ground minus its 50 m box mean finds it; a rise it
  // finds is kept only when the first trace did not already find the same rise.
  const gd: Grid = { ...g, data: reliefFrom(g, integral, DETREND_M) };
  const riseD = riseHeight(gd);
  const seen = traced.map((b) => footprint(b.cells, g.w));
  const extra: Blob[] = [];
  for (const b of [...findBlobs(gd, riseD, MIN_RISE_M, undefined, undefined, true), ...splitBlobs(gd, riseD, MIN_RISE_M)].filter(whole)) {
    const f = footprint(b.cells, g.w);
    if (seen.some((o) => sameRise(o, f))) continue;
    seen.push(f); extra.push(b);
  }
  // Every small rise is measured from the ground it stands on (a plane fitted to a ring round it),
  // before the penalties and the score read its height. Its core, on the raster that traced it,
  // is kept for the scales.
  const small = [...traced.map((b) => ({ b, r: rise })), ...extra.map((b) => ({ b, r: riseD }))].map(({ b, r }) => {
    const core = coreCells(r, b.cells, b.baseM, b.heightM);
    const col = (b.cx - g.x0) / g.cell - 0.5, row = (g.y0 - b.cy) / g.cell - 0.5;
    return { b: { ...b, heightM: planeHeight(g, core, col, row, b.diameterM / 2) }, core };
  });
  const blobs = small.map((s) => s.b);
  // Large mounds on shared raised ground are traced as one rise over the size limit, so the large pass
  // takes the core of a spread footprint and the parts of a joined one, as the small pass does.
  const large = [...findBlobs(g, rise, LARGE_MIN_RISE_M, MAX_DIAM_M, LARGE_MAX_DIAM_M, true), ...splitBlobs(g, rise, LARGE_MIN_RISE_M, MAX_DIAM_M, LARGE_MAX_DIAM_M)].filter(whole);
  const field = findBlobs(g, rise, FIELD_RISE_M);
  // Long winding ridges (effigies) are found on their own; the pieces of one are not scored as domes.
  const ridges = findRidges(g, roads, () => waterMask(input, { maxM2: OPEN_WATER_MAX_M2 }));
  const claimed = (b: Blob) => ridges.some((r) => distanceToRidge(b.cx, b.cy, r) <= RIDGE_CLAIM_M + b.diameterM / 2);
  const flow = flowAccumulation(g);
  if (streams.length) burnStreams(flow, g, linesToUtm(streams, g.zone));
  check();

  onStep('rank', 85);
  type Scored = { c: ScanCandidate; fp: Footprint; large: boolean };
  const scored: Scored[] = [];
  for (const { b, core } of small) {
    if (claimed(b)) continue;
    const persistence = scalesSeen(g, integral, core, b.diameterM);
    const { score, evidence, alt, components } = scoreBlob(b, persistence, domeMatch(g, b), penalties(g, b, blobs, flow, wells, water, field, roads, { r15, r36 }));
    if (score < minScore) continue;
    const recorded = known.some((k) => Math.hypot(k.x - b.cx, k.y - b.cy) <= k.radiusM + b.diameterM / 2);
    scored.push({ c: { x: b.cx, y: b.cy, outline: b.outline, score, heightM: b.heightM, diameterM: b.diameterM, evidence, alt, recorded, components }, fp: footprint(b.cells, g.w), large: false });
  }
  for (const b of large) {
    if (claimed(b)) continue;
    const slope = flankSlope(g, rise, b);
    if (slope < LARGE_MIN_SLOPE) continue;
    const { score, evidence, alt } = scoreLarge(b, slope, domeMatch(g, b), penalties(g, b, large, flow, wells, water, []));
    if (score < minScore) continue;
    const recorded = known.some((k) => Math.hypot(k.x - b.cx, k.y - b.cy) <= k.radiusM + b.diameterM / 2);
    scored.push({ c: { x: b.cx, y: b.cy, outline: b.outline, score, heightM: b.heightM, diameterM: b.diameterM, evidence, alt, recorded }, fp: footprint(b.cells, g.w), large: true });
  }
  // One mound can be traced twice (a core and a split part, or by both passes); copies go before
  // either list is cut, so a copy never takes a place in it.
  const unique = dropDuplicates(scored, (s) => s.fp, (s) => s.c.score);
  const out = unique.filter((s) => !s.large).map((s) => s.c).sort((a, b) => b.score - a.score);
  // Large rises are few and are judged on their own scale, so they are added after the cut
  // and never take a small rise's place in the list.
  const big = unique.filter((s) => s.large).map((s) => s.c).sort((a, b) => b.score - a.score);
  // A ridge is judged on its length and bends, and like a large rise never takes a small rise's place.
  const winding: ScanCandidate[] = [];
  for (const r of ridges) {
    const { score, evidence, alt } = scoreRidge(r);
    if (score < minScore) continue;
    const recorded = known.some((k) => distanceToRidge(k.x, k.y, r) <= k.radiusM + r.widthM);
    winding.push({ x: r.cx, y: r.cy, outline: r.outline, score, heightM: r.reliefM, diameterM: r.lengthM, evidence, alt, recorded });
  }
  onStep('rank', 100);
  return [...out.slice(0, opts.maxCandidates ?? MAX_CANDIDATES), ...big.slice(0, MAX_LARGE), ...winding].sort((a, b) => b.score - a.score);
}
