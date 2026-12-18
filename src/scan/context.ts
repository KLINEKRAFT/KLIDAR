import type { Grid } from './grid.js';
import type { Blob } from './blobs.js';
import { FloodHeap } from './relief.js';

import type { WellUtm } from './wells.js';
import type { MineUtm } from './mines.js';
import { distanceToRing } from './ponds.js';
import { distanceToLine, type RoadUtm } from './roads.js';

export type PenaltyKind = 'drainage' | 'mima-field' | 'flat-pad' | 'linear-ridge' | 'tree-throw' | 'mapped-well' | 'pond' | 'roadside' | 'hollow' | 'rough-ground' | 'pond-near' | 'pad-beside' | 'mine-waste' | 'rough-surface';
/** note: a line for the candidate's evidence, such as the well record found. */
export interface Penalty { kind: PenaltyKind; weight: number; note?: string }

/** A state well record within this far of a rise's edge marks it as a likely well pad. */
export const WELL_REACH_M = 30;
export const WELL_WEIGHT = 0.5;
/**
 * Mapped mine ground (USGS USMIN outlines: tailings, dumps, strip mines) on or within this far of a rise's edge
 * marks it as likely mine waste. At Picher 18 of the 24 best picks were inside an outline or within 30 m of one.
 */
export const MINE_REACH_M = 30;
export const MINE_WEIGHT = 0.5;

/** Pond surfaces (from the lidar mask) or mapped outlines (UTM rings) for the pond check. */
export interface WaterContext { mask?: Uint8Array; ponds?: [number, number][][] }
/**
 * Lidar water within this far of a rise's foot, and at least this much of it, marks a likely pond dam or spoil.
 * 12 m, not 8: in a reviewed scan, the spoil heaps beside two farm ponds stood 9 and 10 m from the water the
 * mask found. The nearest known mound to lidar water in the benchmark parks is 15 m out.
 */
export const POND_REACH_M = 12;
export const POND_MIN_M2 = 20;
/** Mapped outlines are often 5 to 15 m off, so they get a wider margin. */
export const MAPPED_POND_REACH_M = 15;
export const POND_WEIGHT = 0.5;
/**
 * The pond check counts in full for a rise no rounder than the first figure and not at all from the second.
 * At Moundville the borrow pits hold water and are mapped as ponds, so round platform mounds 3 to 6 m from
 * them were losing 50 points. On the benchmark this brought back four mounds and one background rise.
 */
export const POND_ROUND_LO = 0.45;
export const POND_ROUND_HI = 0.65;
/**
 * The round-rise allowance is for built mounds, which stand taller than the spoil from digging a farm pond.
 * Pond spoil in a reviewed scan was round (0.80) and 1.0 to 1.2 m high; every round mound near water in the
 * benchmark parks is 1.9 m or more, those beside water-filled borrow pits 3.4 to 7 m.
 */
export const POND_ROUND_MIN_HEIGHT_M = 1.5;

/**
 * Water further out. Pond-shore spoil and dams were the most common reject in a hand review of a long area scan,
 * and many lay beyond the pond check's reach. Water from POND_REACH_M out to this far from a rise's foot
 * takes up to POND_NEAR_WEIGHT, falling to nothing at the far edge, scaled by roundness as the pond check is:
 * mounds were often built near water, so a round rise is not marked.
 */
export const POND_NEAR_REACH_M = 80;
/** Where that fade starts: 8 m, the pond check's reach before engine 0.12.2, so widening that check does not weigh farther water more. */
export const POND_NEAR_FROM_M = 8;
export const POND_NEAR_WEIGHT = 0.15;
/**
 * A low flat square pad near a rise: oil-field or building ground (well pads, tank batteries, house sites).
 * Only pads under PAD_BESIDE_MAX_M high count, so a platform mound in a group is not taken for one.
 */
export const PAD_BESIDE_REACH_M = 30;
export const PAD_BESIDE_MIN_DIAM_M = 10;
export const PAD_BESIDE_MAX_M = 1;
export const PAD_BESIDE_WEIGHT = 0.25;

/** Upslope area (m2) at or above which a cell counts as a channel. */
export const CHANNEL_M2 = 20000;
/** Distance beyond a rise's edge searched for a channel, in metres. */
export const CHANNEL_REACH_M = 5;
export const MIMA_RADIUS_M = 80;
export const MIMA_MIN_NEIGHBOURS = 4;
/**
 * The crowd check. Most pimple mounds are lower than a candidate has to be, so the twin check
 * above, which only sees other candidates, finds a flagged one standing alone. This one counts
 * every small low rise around it instead.
 */
export const FIELD_RADIUS_M = 150;
/** Rises wider than this are not pimple mounds, as neighbours or as the rise being judged. */
export const FIELD_MAX_DIAM_M = 30;
/** Small rises within FIELD_RADIUS_M at which a rise counts as part of a field. */
export const FIELD_MIN_NEIGHBOURS = 8;
/**
 * Pimple mounds are low and alike. Where the neighbours' middle height is at or below the first
 * figure the crowd counts in full; at or above the second it does not count at all. Measured on
 * 2026-12-14: 0.31 to 0.56 m in the Spiro fields, 0.61 to 1.07 m in the Mound City mound group.
 */
export const FIELD_LOW_M = 0.5;
export const FIELD_TALL_M = 0.65;

/**
 * The sameness check (engine 0.12.5). In the Poteau and Fourche Maline runs of 2026-12-17 the top picks
 * were 26 to 46 m rises about 1 m high in pimple mound fields, and most had no look-alike: they are wider
 * than FIELD_MAX_DIAM_M, and their close neighbours have a middle height of 0.6 to 0.7 m, where the crowd
 * check above fades out to spare mound groups. What told them apart was further out. Counting rises
 * SAME_FROM_M to SAME_TO_M away that are 0.5 to 1.5 times as wide and at least 0.4 times as tall, the
 * Poteau picks had 26 to 96, while built mounds at Mound City had at most 14 and those at Spiro, Moundville,
 * Plum Bayou, Lizard Mound and Effigy Mounds fewer still: a mound group ends, a pimple field goes on.
 * It costs 25 points at SAME_MIN alike, rising to 40 at SAME_FULL, and spares rises taller than
 * SAME_MAX_HEIGHT_M or wider than SAME_MAX_DIAM_M.
 */
export const SAME_FROM_M = 150;
export const SAME_TO_M = 400;
export const SAME_WIDTH_LO = 0.5;
export const SAME_WIDTH_HI = 1.5;
export const SAME_HEIGHT_SHARE = 0.4;
export const SAME_MIN = 25;
export const SAME_FULL = 60;
export const SAME_MAX_HEIGHT_M = 1.5;
export const SAME_MAX_DIAM_M = 50;

/** A rise this small, this close to a mapped road's centre line, is marked as likely fill or spoil. */
export const ROAD_REACH_M = 40;
export const ROAD_MAX_DIAM_M = 15;
export const ROAD_WEIGHT = 0.25;
/**
 * A rise in a pit or hollow: the ground just outside it sits this far below its surroundings (the mean
 * within 36 m), and by at least this share of the rise's own height. A tall mound pulls that mean up by
 * itself, which is why the share is needed. Spoil left in a borrow pit is the usual cause.
 */
export const HOLLOW_MIN_M = 0.3;
export const HOLLOW_SHARE = 0.4;
export const HOLLOW_WEIGHT = 0.25;
/**
 * Pitted or broken ground: the share of ground within this reach that lies at least PIT_DEPTH_M below
 * its surroundings (the mean within 15 m). From PIT_MIN_SHARE the rise loses 15 points, rising to 30 at
 * PIT_FULL_SHARE. On the saved park grids known mounds sat under 2.5% and one borrow pit adds about 1%.
 */
export const PIT_REACH_M = 60;
export const PIT_DEPTH_M = 0.8;
export const PIT_MIN_SHARE = 0.05;
export const PIT_FULL_SHARE = 0.15;
/** Local relief at 15 m and 36 m, as the pipeline already computes it. */
export interface ReliefContext { r15: Float32Array; r36: Float32Array }

/**
 * D8 flow accumulation (upslope area in m2) on the depression-filled surface.
 * Flats are given a tiny gradient by the fill so water always reaches the edge.
 */
export function flowAccumulation(g: Grid): Float32Array {
  const { w, h, data } = g;
  const n = w * h;
  const filled = new Float32Array(n);
  const done = new Uint8Array(n);
  const order = new Uint32Array(n);
  let k = 0;
  const heap = new FloodHeap(n);
  const EPS = 1e-4;
  const seed = (i: number) => { if (!done[i]) { done[i] = 1; filled[i] = data[i]; heap.push(filled[i], i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (heap.size) {
    const i = heap.pop(), lvl = heap.top;
    order[k++] = i;
    const y = (i / w) | 0, x = i - y * w;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
      const j = yy * w + xx;
      if (done[j]) continue;
      done[j] = 1;
      filled[j] = Math.max(data[j], lvl + EPS);
      heap.push(filled[j], j);
    }
  }
  const acc = new Float32Array(n).fill(g.cell * g.cell);
  for (let q = n - 1; q >= 0; q--) {
    const i = order[q];
    const y = (i / w) | 0, x = i - y * w;
    let best = -1, drop = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
      const j = yy * w + xx;
      const s = (filled[i] - filled[j]) / (dx && dy ? Math.SQRT2 : 1);
      if (s > drop) { drop = s; best = j; }
    }
    if (best >= 0) acc[best] += acc[i];
  }
  return acc;
}

/** Context checks for the common things that look like mounds but are not. */
/** field: every low rise in the scan (down to FIELD_RISE_M), for the crowd check; the candidates alone when left out. */
export function penalties(g: Grid, b: Blob, all: Blob[], flow: Float32Array, wells: WellUtm[] = [], water: WaterContext = {}, field: Pick<Blob, 'cx' | 'cy' | 'diameterM' | 'heightM'>[] = all, roads: RoadUtm[] = [], relief?: ReliefContext, mines: MineUtm[] = []): Penalty[] {
  const out: Penalty[] = [];

  // Pond dam or spoil: a rise at the edge of a pond.
  const pond = pondNote(g, b, water);
  // A dam or a spoil bank follows the water's edge; a built mound beside a water-filled borrow pit is round.
  const oblong = Math.max(0, Math.min(1, (POND_ROUND_HI - b.circularity) / (POND_ROUND_HI - POND_ROUND_LO)));
  if (pond) {
    // Close by, round only spares a rise taller than a heap of spoil, which can be round too.
    const share = b.heightM < POND_ROUND_MIN_HEIGHT_M ? 1 : oblong;
    if (share > 0) out.push({ kind: 'pond', weight: POND_WEIGHT * share, note: share < 1 ? `${pond} (counted for less: the rise is round)` : pond });
  } else if (oblong > 0) {
    // Water further out: likely spoil from digging the pond, counted for less the further it is.
    const near = waterNearNote(g, b, water);
    if (near) {
      const fade = Math.max(0, Math.min(1, 1 - (near.gapM - POND_NEAR_FROM_M) / (POND_NEAR_REACH_M - POND_NEAR_FROM_M)));
      const weight = Math.round(POND_NEAR_WEIGHT * fade * oblong * 1000) / 1000;
      if (weight > 0) out.push({ kind: 'pond-near', weight, note: near.note });
    }
  }

  // Oil-field or building ground: a low flat square pad close by. Parts of the same rise overlap it and are skipped.
  if (!padShaped(b)) {
    let padGap = Infinity;
    for (const o of all) {
      if (o === b || !padShaped(o) || o.heightM >= PAD_BESIDE_MAX_M || o.diameterM < PAD_BESIDE_MIN_DIAM_M) continue;
      const gap = Math.hypot(o.cx - b.cx, o.cy - b.cy) - o.diameterM / 2 - b.diameterM / 2;
      if (gap > 0 && gap < padGap) padGap = gap;
    }
    if (padGap <= PAD_BESIDE_REACH_M) out.push({ kind: 'pad-beside', weight: PAD_BESIDE_WEIGHT, note: `Flat square pad ${Math.round(padGap)} m away: likely oil-field or building ground` });
  }

  // Oil or gas well pad: a state well record on or right beside the rise.
  let nearest: WellUtm | null = null, nearestD = Infinity;
  for (const w of wells) {
    const d = Math.hypot(w.x - b.cx, w.y - b.cy);
    if (d < nearestD) { nearest = w; nearestD = d; }
  }
  if (nearest && nearestD <= b.diameterM / 2 + WELL_REACH_M) {
    const who = nearest.name ? ` (${nearest.name})` : '';
    out.push({ kind: 'mapped-well', weight: WELL_WEIGHT, note: `State well record ${Math.round(nearestD)} m away: ${nearest.label}${who}` });
  }
  // Mine waste: a rise on or right beside mapped tailings, a dump or strip-mine ground.
  let mine: MineUtm | null = null, mineGap = Infinity;
  for (const m of mines) {
    const d = Math.max(0, distanceToRing(b.cx, b.cy, m.ring) - b.diameterM / 2);
    if (d < mineGap) { mine = m; mineGap = d; }
  }
  if (mine && mineGap <= MINE_REACH_M) {
    const where = distanceToRing(b.cx, b.cy, mine.ring) === 0 ? 'under the rise' : `${Math.round(mineGap)} m away`;
    out.push({ kind: 'mine-waste', weight: MINE_WEIGHT, note: `${mine.label} ${where}; USGS mine features` });
  }
  // Roadside fill or spoil: a small rise close to a mapped road.
  if (b.diameterM <= ROAD_MAX_DIAM_M) {
    let road: RoadUtm | null = null, roadD = Infinity;
    for (const r of roads) {
      const d = distanceToLine(b.cx, b.cy, r.line);
      if (d < roadD) { road = r; roadD = d; }
    }
    if (road && roadD <= ROAD_REACH_M) out.push({ kind: 'roadside', weight: ROAD_WEIGHT, note: `Mapped road ${Math.round(roadD)} m away${road.name ? ` (${road.name})` : ''}` });
  }
  const { w, h, cell } = g;
  const mx = (b.cx - g.x0) / cell - 0.5, my = (g.y0 - b.cy) / cell - 0.5;

  if (relief) {
    const rad = b.diameterM / 2 / cell, far = rad + PIT_REACH_M / cell;
    const beside: number[] = [];
    let ground = 0, pits = 0;
    for (let y = Math.max(0, Math.floor(my - far)); y <= Math.min(h - 1, Math.ceil(my + far)); y++) {
      for (let x = Math.max(0, Math.floor(mx - far)); x <= Math.min(w - 1, Math.ceil(mx + far)); x++) {
        const d = Math.hypot(x - mx, y - my) - rad, i = y * w + x;
        if (d >= 2 / cell && d <= 10 / cell) beside.push(relief.r36[i]);
        if (d >= 8 / cell && d <= PIT_REACH_M / cell) { ground++; if (relief.r15[i] < -PIT_DEPTH_M) pits++; }
      }
    }
    beside.sort((p, q) => p - q);
    const sunk = beside.length ? -beside[beside.length >> 1] : 0;
    if (sunk >= HOLLOW_MIN_M && sunk >= HOLLOW_SHARE * b.heightM) {
      out.push({ kind: 'hollow', weight: HOLLOW_WEIGHT, note: `Ground beside it sits ${sunk.toFixed(1)} m below its surroundings` });
    }
    const share = ground ? pits / ground : 0;
    if (share >= PIT_MIN_SHARE) {
      const t = Math.min(1, (share - PIT_MIN_SHARE) / (PIT_FULL_SHARE - PIT_MIN_SHARE));
      out.push({ kind: 'rough-ground', weight: 0.15 + 0.15 * t, note: `${Math.round(share * 100)}% of the ground within ${PIT_REACH_M} m is pitted or broken` });
    }
  }
  const rEdge = b.lengthM / 2 / cell;
  const reach = rEdge + CHANNEL_REACH_M / cell;

  // Drainage: a channel runs through or right beside the rise (pond dams).
  let maxFlow = 0;
  const nearPts: number[][] = [], farPts: number[][] = [];
  const R = Math.ceil(reach + 12);
  const inBlob = new Set(b.cells);
  for (let y = Math.max(0, Math.floor(my - R)); y <= Math.min(h - 1, Math.ceil(my + R)); y++) {
    for (let x = Math.max(0, Math.floor(mx - R)); x <= Math.min(w - 1, Math.ceil(mx + R)); x++) {
      const i = y * w + x;
      const d = Math.hypot(x - mx, y - my);
      if (d <= reach && flow[i] > maxFlow) maxFlow = flow[i];
      if (inBlob.has(i)) continue;
      const out_ = d - b.diameterM / 2 / cell;
      if (out_ >= 1 && out_ <= 10) nearPts.push([x, y, g.data[i]]);
      else if (out_ > 12) farPts.push([x, y, g.data[i]]);
    }
  }
  if (maxFlow >= CHANNEL_M2) out.push({ kind: 'drainage', weight: 0.6 });

  // Natural mound field: many look-alike rises close by.
  const twins = all.filter((o) => o !== b
    && Math.hypot(o.cx - b.cx, o.cy - b.cy) <= MIMA_RADIUS_M
    && Math.abs(o.diameterM - b.diameterM) <= 0.6 * b.diameterM
    && Math.abs(o.heightM - b.heightM) <= 0.6 * b.heightM).length;
  let crowd = 0;
  const heights: number[] = [];
  if (b.diameterM <= FIELD_MAX_DIAM_M) for (const o of field) {
    const d = Math.hypot(o.cx - b.cx, o.cy - b.cy);
    if (d > 1 && d <= FIELD_RADIUS_M && o.diameterM <= FIELD_MAX_DIAM_M) { crowd++; heights.push(o.heightM); }
  }
  heights.sort((x, y) => x - y);
  const middle = heights.length ? heights[heights.length >> 1] : 0;
  // 1 for a crowd of low rises, fading to 0 where the neighbours are taller: a mound group, not a field.
  const low = Math.max(0, Math.min(1, (FIELD_TALL_M - middle) / (FIELD_TALL_M - FIELD_LOW_M)));
  const twinWeight = twins >= MIMA_MIN_NEIGHBOURS ? Math.min(0.6, 0.25 + 0.05 * twins) : 0;
  // 0.25 at eight neighbours, rising to 0.4 at twenty or more.
  const crowdWeight = crowd >= FIELD_MIN_NEIGHBOURS ? low * Math.min(0.4, 0.25 + 0.0125 * (crowd - FIELD_MIN_NEIGHBOURS)) : 0;
  // Sameness: rises like this one that carry on well beyond it.
  let alike = 0;
  if (b.heightM <= SAME_MAX_HEIGHT_M && b.diameterM <= SAME_MAX_DIAM_M) for (const o of field) {
    const d = Math.hypot(o.cx - b.cx, o.cy - b.cy);
    if (d < SAME_FROM_M || d > SAME_TO_M) continue;
    if (o.diameterM < SAME_WIDTH_LO * b.diameterM || o.diameterM > SAME_WIDTH_HI * b.diameterM) continue;
    if (o.heightM < SAME_HEIGHT_SHARE * b.heightM) continue;
    alike++;
  }
  const sameWeight = alike >= SAME_MIN ? Math.round((0.25 + 0.15 * Math.min(1, (alike - SAME_MIN) / (SAME_FULL - SAME_MIN))) * 1000) / 1000 : 0;
  if (twinWeight || crowdWeight || sameWeight) {
    const notes = [
      ...(crowdWeight ? [`${crowd} similar low rises within ${FIELD_RADIUS_M} m`] : []),
      ...(sameWeight ? [`${alike} similar rises ${SAME_FROM_M} to ${SAME_TO_M} m away`] : []),
    ];
    out.push({ kind: 'mima-field', weight: Math.max(twinWeight, crowdWeight, sameWeight), ...(notes.length ? { note: notes.join('; ') } : {}) });
  }

  // House or well pad: square sides and a flat top, and a reason to think it modern. A clean,
  // free-standing flat-topped rise 1 m or taller is as likely a platform mound, so it is left unmarked.
  const padWhy = padShaped(b) ? padReason(b, out.some((p) => p.kind === 'mapped-well'), roads) : null;
  if (padWhy) out.push({ kind: 'flat-pad', weight: 0.35, note: padWhy });

  // Terrace or berm: long and narrow.
  if (b.elongation > 3) out.push({ kind: 'linear-ridge', weight: 0.4 });

  // Tree throw: a small rise with a pit on one side (not a ring ditch all round).
  // Residuals against a plane fitted to the far ring, so a slope is not read as a pit.
  if (b.diameterM < 16 && nearPts.length && farPts.length >= 10) {
    const plane = fitPlane(farPts);
    if (plane) {
      let min = Infinity, sum = 0;
      for (const [x, y, z] of nearPts) { const r = z - (plane[0] * x + plane[1] * y + plane[2]); min = Math.min(min, r); sum += r; }
      const pit = -min, ring = -sum / nearPts.length;
      if (pit > 0.3 * b.heightM && pit > 0.2 && ring < pit / 2) out.push({ kind: 'tree-throw', weight: 0.4 });
    }
  }
  return out;
}

/** Square sides and a flat top: a house or well pad, or a platform. */
export const PAD_RECT = 0.85;
export const PAD_FLAT = 0.5;
/** A pad-shaped rise lower than this is taken for a modern pad. */
export const PAD_LOW_M = 1;
/** A pad-shaped rise clear on this many of eight sides or fewer is set against a bank or cut into a slope. */
export const PAD_MAX_CLEAR = 6;
/** A mapped road this close to a pad-shaped rise's edge marks it as a modern pad. */
export const PAD_ROAD_REACH_M = 40;
export const padShaped = (b: Pick<Blob, 'rectangularity' | 'flatTop'>): boolean => b.rectangularity > PAD_RECT && b.flatTop > PAD_FLAT;
/** Evidence for a pad-shaped rise with none of the reasons: it could be a platform mound or a modern pad. */
export const PAD_UNSURE = 'Flat top and square sides: a platform mound and a modern pad look alike here, so check the aerial photo';

/** Why a pad-shaped rise is taken for a modern pad, or null when nothing says so. The first reason that holds is given. */
function padReason(b: Blob, wellHit: boolean, roads: RoadUtm[]): string | null {
  if (wellHit) return 'Flat top and square sides beside a state well record';
  let road: RoadUtm | null = null, roadGap = Infinity;
  for (const r of roads) {
    const d = distanceToLine(b.cx, b.cy, r.line) - b.diameterM / 2;
    if (d < roadGap) { road = r; roadGap = d; }
  }
  if (road && roadGap <= PAD_ROAD_REACH_M) return `Flat top and square sides, mapped road ${Math.max(0, Math.round(roadGap))} m away${road.name ? ` (${road.name})` : ''}`;
  if (b.clearSides <= PAD_MAX_CLEAR) return 'Flat top and square sides, set against a bank or cut into a slope';
  if (b.heightM < PAD_LOW_M) return 'Flat top and square sides, under 1 m high';
  return null;
}

/**
 * Water within POND_NEAR_REACH_M of a rise's foot, from the lidar or the map: the gap to the nearest and a line
 * for the evidence. Lidar water must cover at least POND_MIN_M2 in reach and lie below the rise's top.
 */
export function waterNearNote(g: Grid, b: Blob, water: WaterContext): { gapM: number; note: string } | null {
  const radius = b.diameterM / 2;
  const notes: string[] = [];
  let gapM = Infinity;
  if (water.mask) {
    const { w, h, cell } = g;
    const mx = (b.cx - g.x0) / cell - 0.5, my = (g.y0 - b.cy) / cell - 0.5;
    const R = (radius + POND_NEAR_REACH_M) / cell;
    let top = -Infinity;
    for (const i of b.cells) if (g.data[i] > top) top = g.data[i];
    let cells = 0, sumZ = 0, nearest = Infinity;
    for (let y = Math.max(0, Math.floor(my - R)); y <= Math.min(h - 1, Math.ceil(my + R)); y++) {
      for (let x = Math.max(0, Math.floor(mx - R)); x <= Math.min(w - 1, Math.ceil(mx + R)); x++) {
        const i = y * w + x;
        if (!water.mask[i]) continue;
        const d = Math.hypot(x - mx, y - my);
        if (d > R) continue;
        cells++; sumZ += g.data[i];
        nearest = Math.min(nearest, d * cell);
      }
    }
    if (cells * cell * cell >= POND_MIN_M2 && sumZ / cells < top - 0.2) {
      const gap = Math.max(0, nearest - radius);
      gapM = Math.min(gapM, gap);
      notes.push(`Level water surface ${Math.round(gap)} m away in the lidar: possible spoil from a pond`);
    }
  }
  let best = Infinity;
  for (const r of water.ponds ?? []) best = Math.min(best, distanceToRing(b.cx, b.cy, r));
  if (best - radius <= POND_NEAR_REACH_M) {
    const gap = Math.max(0, best - radius);
    gapM = Math.min(gapM, gap);
    notes.push(`Mapped pond or reservoir ${Math.round(gap)} m away (USGS NHD)`);
  }
  return notes.length ? { gapM, note: notes.join('; ') } : null;
}

function pondNote(g: Grid, b: Blob, water: WaterContext): string | null {
  const notes: string[] = [];
  const radius = b.diameterM / 2;
  if (water.mask) {
    const { w, h, cell } = g;
    const mx = (b.cx - g.x0) / cell - 0.5, my = (g.y0 - b.cy) / cell - 0.5;
    const R = (radius + POND_REACH_M) / cell;
    let top = -Infinity;
    for (const i of b.cells) if (g.data[i] > top) top = g.data[i];
    let cells = 0, sumZ = 0, nearest = Infinity;
    for (let y = Math.max(0, Math.floor(my - R)); y <= Math.min(h - 1, Math.ceil(my + R)); y++) {
      for (let x = Math.max(0, Math.floor(mx - R)); x <= Math.min(w - 1, Math.ceil(mx + R)); x++) {
        const i = y * w + x;
        if (!water.mask[i]) continue;
        const d = Math.hypot(x - mx, y - my);
        if (d > R) continue;
        cells++; sumZ += g.data[i];
        nearest = Math.min(nearest, d * cell);
      }
    }
    // Enough water close by, and lying below the top of the rise.
    if (cells * cell * cell >= POND_MIN_M2 && sumZ / cells < top - 0.2) {
      notes.push(`Level water surface ${Math.max(0, Math.round(nearest - radius))} m from the rise in the lidar: a likely pond`);
    }
  }
  let best = Infinity;
  for (const r of water.ponds ?? []) best = Math.min(best, distanceToRing(b.cx, b.cy, r));
  if (best - radius <= MAPPED_POND_REACH_M) notes.push(`Mapped pond or reservoir ${Math.max(0, Math.round(best - radius))} m away (USGS NHD)`);
  return notes.length ? notes.join('; ') : null;
}

/** Least-squares plane z = a x + b y + c through [x, y, z] points. */
function fitPlane(pts: number[][]): [number, number, number] | null {
  let n = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
  for (const [x, y, z] of pts) { n++; sx += x; sy += y; sz += z; sxx += x * x; syy += y * y; sxy += x * y; sxz += x * z; syz += y * z; }
  const m = [[sxx, sxy, sx, sxz], [sxy, syy, sy, syz], [sx, sy, n, sz]];
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-9) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k]; }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}
