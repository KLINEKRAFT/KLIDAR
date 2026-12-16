// The engine benchmark: run the scan on saved lidar for labelled areas and report how well it
// separates labelled mounds from background ground.
//
//   npm run bench -- fetch            download lidar and look-alike data for every area in the labels file
//   npm run bench -- run <tag>        run the current engine and save results under that tag
//   npm run bench -- compare <a> <b>  show what changed between two saved runs
//   npm run bench -- measure          time one scan of a fixed synthetic grid (no labels or downloads needed)
//
// The labels file and everything downloaded stay in bench/data (or KLIDAR_BENCH_DIR), which git ignores:
// mound positions are never committed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { findTiles } from '../src/elevation/tiles.js';
import { readWindow, windowBounds, windowForView, type UtmWindow } from '../src/elevation/read.js';
import { fetchFlowlines } from '../src/scan/nhd.js';
import { fetchWells, type Well } from '../src/scan/wells.js';
import { fetchWaterbodies } from '../src/scan/ponds.js';
import { fetchRoads, type Road } from '../src/scan/roads.js';
import { fetchMines, type Mine } from '../src/scan/mines.js';
import { runPipeline, ENGINE_VERSION } from '../src/scan/pipeline.js';
import type { Grid } from '../src/scan/grid.js';
import { toUtm } from '../src/geo/utm.js';
import { backgroundByKind, matchLabels, summarize, type AreaResult, type Summary } from './metrics.js';

interface AreaSpec {
  id: string;
  kind: 'sites' | 'background';
  lat: number;
  lng: number;
  /** Half the side of the square scanned, in metres (at most 1000). */
  half_m: number;
  labels?: { name: string; lat: number; lng: number; radius_m: number }[];
  note?: string;
}
/** mines: added in engine 0.12.3; a lookups file saved before then has none and gets them on the next fetch. */
interface Lookups { streams: [number, number][][]; wells: Well[]; ponds: [number, number][][]; roads: Road[]; mines?: Mine[]; failed: string[] }
interface SavedCandidate { x: number; y: number; score: number; d: number; h: number; alt: string; kind?: string; label?: string }
interface SavedRun { tag: string; engine: string; when: string; minScore: number; areas: (AreaResult & { candidates: SavedCandidate[] })[]; summary: Summary }

const DIR = resolve(process.env.KLIDAR_BENCH_DIR || 'bench/data');
const LABELS = join(DIR, 'labels.json');
/** Kept well under the app's cut-offs so a change that lowers scores still shows where they went. */
const MIN_SCORE = 30;
const MAX_PER_AREA = 400;

const specs = (): AreaSpec[] => {
  if (!existsSync(LABELS)) throw new Error(`No labels file at ${LABELS}. See docs/bench.md for its layout.`);
  return (JSON.parse(readFileSync(LABELS, 'utf8')) as { areas: AreaSpec[] }).areas;
};
const windowOf = (a: AreaSpec): UtmWindow => {
  const dLat = a.half_m / 111000, dLng = a.half_m / (111000 * Math.cos((a.lat * Math.PI) / 180));
  return windowForView([a.lng - dLng, a.lat - dLat, a.lng + dLng, a.lat + dLat]);
};
const gridFile = (id: string) => join(DIR, 'grids', id);
const loadGrid = (id: string): Grid => {
  const meta = JSON.parse(readFileSync(`${gridFile(id)}.json`, 'utf8')) as Omit<Grid, 'data'>;
  const b = readFileSync(`${gridFile(id)}.bin`);
  return { ...meta, data: new Float32Array(b.buffer, b.byteOffset, b.length / 4) };
};

async function fetchAll(): Promise<void> {
  mkdirSync(join(DIR, 'grids'), { recursive: true });
  for (const a of specs()) {
    const win = windowOf(a), box = windowBounds(win);
    if (!existsSync(`${gridFile(a.id)}.bin`)) {
      try {
        const g = await readWindow(await findTiles(box), win);
        writeFileSync(`${gridFile(a.id)}.bin`, Buffer.from(g.data.buffer, g.data.byteOffset, g.data.byteLength));
        writeFileSync(`${gridFile(a.id)}.json`, JSON.stringify({ w: g.w, h: g.h, cell: g.cell, x0: g.x0, y0: g.y0, zone: g.zone }));
        console.log(`${a.id}: lidar saved, ${g.w} x ${g.h} m`);
      } catch (e) { console.log(`${a.id}: lidar FAILED (${e instanceof Error ? e.message : e})`); continue; }
    } else console.log(`${a.id}: lidar already saved`);
    const lf = `${gridFile(a.id)}.lookups.json`;
    const old: Lookups | null = existsSync(lf) ? (JSON.parse(readFileSync(lf, 'utf8')) as Lookups) : null;
    if (old && !old.failed.length && old.mines) continue;
    // A lookup that fails is recorded and asked again next time, so a run never silently lacks a check.
    const failed: string[] = [];
    const get = async <T>(name: string, p: () => Promise<T[]>): Promise<T[]> => { try { return await p(); } catch { failed.push(name); return []; } };
    const t = (ms: number): typeof fetch => (u, i) => fetch(u, { ...i, signal: AbortSignal.timeout(ms) });
    // Saved before the mine check: only the mine outlines are new, so the rest is kept as it was.
    if (old && !old.failed.length) {
      writeFileSync(lf, JSON.stringify({ ...old, mines: await get('mines', () => fetchMines(box, t(30000))), failed }));
      console.log(`${a.id}: mine outlines added${failed.length ? `, FAILED: ${failed.join(', ')}` : ''}`);
      continue;
    }
    const look: Lookups = {
      streams: await get('streams', () => fetchFlowlines(box, t(30000))),
      wells: await get('wells', () => fetchWells(box, t(30000))),
      ponds: await get('ponds', () => fetchWaterbodies(box, t(30000))),
      roads: await get('roads', () => fetchRoads(box, t(30000))),
      mines: await get('mines', () => fetchMines(box, t(30000))),
      failed,
    };
    writeFileSync(lf, JSON.stringify(look));
    console.log(`${a.id}: look-alike data saved${failed.length ? `, FAILED: ${failed.join(', ')}` : ''}`);
  }
}

function run(tag: string): void {
  const areas: SavedRun['areas'] = [];
  for (const a of specs()) {
    if (!existsSync(`${gridFile(a.id)}.bin`)) { console.log(`${a.id}: no saved lidar, skipped (run fetch first)`); continue; }
    const g = loadGrid(a.id);
    const lf = `${gridFile(a.id)}.lookups.json`;
    const look: Lookups = existsSync(lf) ? (JSON.parse(readFileSync(lf, 'utf8')) as Lookups) : { streams: [], wells: [], ponds: [], roads: [], failed: ['all'] };
    if (look.failed.length) console.log(`${a.id}: running without ${look.failed.join(', ')}`);
    const cands = runPipeline(g, { minScore: MIN_SCORE, maxCandidates: MAX_PER_AREA, streams: look.streams, wells: look.wells, ponds: look.ponds, roads: look.roads, mines: look.mines ?? [] });
    const labels = (a.labels ?? []).map((l) => { const [x, y] = toUtm(l.lng, l.lat, g.zone); return { name: l.name, x, y, radiusM: l.radius_m }; });
    const m = matchLabels(labels, cands);
    const near = (c: { x: number; y: number }) => labels.find((l) => Math.hypot(c.x - l.x, c.y - l.y) <= Math.max(l.radiusM, 15))?.name;
    areas.push({
      id: a.id, kind: a.kind, km2: (g.w * g.h * g.cell * g.cell) / 1e6, labels: m.labels, unlabelled: m.unlabelled.map((c) => c.score),
      candidates: cands.map((c) => ({ x: Math.round(c.x), y: Math.round(c.y), score: c.score, d: Math.round(c.diameterM), h: +c.heightM.toFixed(2), alt: c.alt, kind: c.kind, ...(near(c) ? { label: near(c) } : {}) })),
    });
  }
  const saved: SavedRun = { tag, engine: ENGINE_VERSION, when: new Date().toISOString(), minScore: MIN_SCORE, areas, summary: summarize(areas) };
  mkdirSync(join(DIR, 'runs'), { recursive: true });
  writeFileSync(join(DIR, 'runs', `${tag}.json`), JSON.stringify(saved));
  print(saved);
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
function print(r: SavedRun): void {
  console.log(`\nRun "${r.tag}", engine ${r.engine}`);
  for (const a of r.areas) {
    if (a.kind === 'sites') {
      const caught = a.labels.filter((l) => l.caught);
      console.log(`  ${a.id}: ${caught.length} of ${a.labels.length} labelled mounds found; ${a.unlabelled.length} other possibilities`);
      for (const l of a.labels) console.log(`    ${l.name.padEnd(22)} ${l.caught ? `score ${String(l.score).padStart(3)}  rank ${l.rank}` : 'missed'}`);
    } else {
      const n = (s: number) => a.unlabelled.filter((v) => v >= s).length;
      console.log(`  ${a.id}: background, ${a.km2.toFixed(1)} km2; ${n(50)} at 50+, ${n(70)} at 70+, ${n(90)} at 90+`);
    }
  }
  const s = r.summary;
  console.log(`\n  ${s.labels} labelled mounds, ${s.backgroundKm2.toFixed(1)} km2 of background`);
  console.log('  Score  Mounds kept      Background per km2');
  for (const row of s.rows) console.log(`  ${String(row.score).padStart(4)}+  ${String(row.kept).padStart(3)} (${pct(row.recall).padStart(4)})      ${row.backgroundPerKm2.toFixed(1)}`);
  console.log(`  Separation: ${s.separation === null ? 'n/a' : pct(s.separation)} (chance a labelled mound outscores a background possibility)`);
  console.log(`  ${byKindLine(r.areas)}\n`);
}

/** Background possibilities per km2 at 50+ and 70+ by kind, so a new kind's false alarms are seen on their own. */
function byKindLine(areas: SavedRun['areas']): string {
  const at50 = backgroundByKind(areas), at70 = backgroundByKind(areas, 70);
  const kinds = Object.keys(at50).sort();
  return kinds.length ? `Background per km2 by kind (50+ / 70+): ${kinds.map((k) => `${k} ${at50[k].toFixed(2)} / ${(at70[k] ?? 0).toFixed(2)}`).join(', ')}` : 'Background per km2 by kind: none at 50+';
}

function compare(aTag: string, bTag: string): void {
  const load = (t: string) => JSON.parse(readFileSync(join(DIR, 'runs', `${t}.json`), 'utf8')) as SavedRun;
  const a = load(aTag), b = load(bTag);
  console.log(`\n"${a.tag}" (engine ${a.engine})  ->  "${b.tag}" (engine ${b.engine})`);
  console.log('  Score  Mounds kept        Background per km2');
  a.summary.rows.forEach((ra, i) => {
    const rb = b.summary.rows[i];
    console.log(`  ${String(ra.score).padStart(4)}+  ${String(ra.kept).padStart(3)} -> ${String(rb.kept).padEnd(3)}        ${ra.backgroundPerKm2.toFixed(1)} -> ${rb.backgroundPerKm2.toFixed(1)}`);
  });
  const sep = (s: Summary) => (s.separation === null ? 'n/a' : pct(s.separation));
  console.log(`  Separation: ${sep(a.summary)} -> ${sep(b.summary)}`);
  console.log(`  Before: ${byKindLine(a.areas)}`);
  console.log(`  After:  ${byKindLine(b.areas)}`);
  console.log('\n  Labelled mounds whose score changed:');
  let any = false;
  for (const area of a.areas) {
    const other = b.areas.find((x) => x.id === area.id);
    for (const l of area.labels) {
      const m = other?.labels.find((x) => x.name === l.name);
      if (m && m.score !== l.score) { any = true; console.log(`    ${area.id} / ${l.name}: ${l.caught ? l.score : 'missed'} -> ${m.caught ? m.score : 'missed'}`); }
    }
  }
  if (!any) console.log('    none');
  console.log('');
}

/**
 * A fixed 2000 x 2000 m grid of made-up ground: gently rolling (summed sines) with 200 cosine domes
 * from 6 to 60 m across, placed by a fixed sequence, so every run scans the same ground.
 */
function measureGrid(): Grid {
  const w = 2000, h = 2000;
  const data = new Float32Array(w * h);
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    data[r * w + c] = 200 + 3 * Math.sin(c / 310) + 2 * Math.cos(r / 270) + 0.8 * Math.sin((c + r) / 95) + 0.3 * Math.sin((c - 2 * r) / 41);
  }
  let seed = 12345;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let k = 0; k < 200; k++) {
    const cx = 80 + next() * (w - 160), cy = 80 + next() * (h - 160);
    const radius = 3 + next() * 27, height = 0.4 + next() * 2.6;
    for (let r = Math.max(0, Math.floor(cy - radius)); r <= Math.min(h - 1, Math.ceil(cy + radius)); r++) {
      for (let c = Math.max(0, Math.floor(cx - radius)); c <= Math.min(w - 1, Math.ceil(cx + radius)); c++) {
        const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy) / radius;
        if (d < 1) data[r * w + c] += height * 0.5 * (1 + Math.cos(Math.PI * d));
      }
    }
  }
  return { w, h, cell: 1, x0: 500000, y0: 4000000, zone: 15, data };
}

/** Time one scan of the fixed grid. `--no-rings` is accepted for the ring milestone and ignored until it exists. */
function measure(): void {
  const g = measureGrid();
  const t0 = performance.now();
  const cands = runPipeline(g, { minScore: MIN_SCORE, maxCandidates: MAX_PER_AREA });
  const ms = performance.now() - t0;
  const rssMb = process.resourceUsage().maxRSS / 1024;
  console.log(`engine ${ENGINE_VERSION}: ${Math.round(ms)} ms, peak memory ${Math.round(rssMb)} MB, ${cands.length} possibilities`);
}

const [cmd, x, y] = process.argv.slice(2);
try {
  if (cmd === 'fetch') await fetchAll();
  else if (cmd === 'run') run(x || `engine-${ENGINE_VERSION}`);
  else if (cmd === 'compare' && x && y) compare(x, y);
  else if (cmd === 'measure') measure();
  else if (cmd === 'show' && x) print(JSON.parse(readFileSync(join(DIR, 'runs', `${x}.json`), 'utf8')) as SavedRun);
  else console.log('Usage: npm run bench -- fetch | run <tag> | show <tag> | compare <tagA> <tagB> | measure');
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
}
