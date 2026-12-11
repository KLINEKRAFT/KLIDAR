import { readFileSync } from 'node:fs';
import { runPipeline, type ScanStep } from '../../src/scan/pipeline';
import { flat, tilted, dome, damAcrossValley, loadSpiro } from './synth';

test('a flat field gives no candidates', () => {
  expect(runPipeline(flat(300, 300))).toEqual([]);
});

test('domes rank above a dam and steps report in order', () => {
  const g = damAcrossValley(flat(400, 400), 200, 80);
  dome(g, 80, 250, 12, 1.2); dome(g, 320, 300, 15, 1.5); dome(g, 280, 200, 10, 1);
  const steps: ScanStep[] = [];
  const c = runPipeline(g, { onStep: (s) => { if (steps.at(-1) !== s) steps.push(s); } });
  expect(steps).toEqual(['clean', 'relief', 'shapes', 'rank']);
  expect(c.length).toBeGreaterThanOrEqual(3);
  const domes = c.filter((k) => k.alt === 'Unknown');
  expect(domes.length).toBe(3);
  const dam = c.find((k) => k.alt === 'Pond dam');
  if (dam) expect(Math.min(...domes.map((d) => d.score))).toBeGreaterThan(dam.score);
});

test('a candidate on a known point is marked recorded', () => {
  const g = dome(tilted(200, 200), 100, 100, 15, 1.5);
  g.x0 = 1000; g.y0 = 2000;
  const [c] = runPipeline(g, { known: [{ id: 'k1', x: 1100, y: 1900, radiusM: 10 }] });
  expect(c.recorded).toBe(true);
  const [d] = runPipeline(g, { known: [{ id: 'k2', x: 1300, y: 1700, radiusM: 10 }] });
  expect(d.recorded).toBe(false);
});

test('no candidates come from filled no-data holes', () => {
  const g = flat(200, 200);
  for (let r = 85; r < 115; r++) for (let c = 85; c < 115; c++) g.data[r * 200 + c] = NaN;
  dome(g, 100, 100, 15, 1.5); // NaN stays NaN
  expect(runPipeline(g)).toEqual([]);
});

test('an aborted scan throws AbortError', () => {
  const ac = new AbortController();
  ac.abort();
  expect(() => runPipeline(dome(flat(), 100, 100, 15, 1), { signal: ac.signal })).toThrow(/abort/i);
});

test('at most 20 candidates, none under 30, sorted by score', () => {
  const g = flat(600, 600);
  for (let i = 0; i < 30; i++) dome(g, 40 + (i % 6) * 100 + (i * 7) % 13, 40 + Math.floor(i / 6) * 110, 10 + (i % 4), 0.8 + (i % 3) * 0.4);
  const c = runPipeline(g);
  expect(c.length).toBeLessThanOrEqual(20);
  expect(c.every((k) => k.score >= 30)).toBe(true);
  expect(c.map((k) => k.score)).toEqual([...c.map((k) => k.score)].sort((a, b) => b - a));
});

// Spiro labels are provisional (see tests/fixtures/spiro-labels.json). Until Colin
// confirms them, this test pins what is certain: the two clear round rises south of
// Craig Mound are found and ranked near the top, and the scan is fast enough. The
// false-hit bound waits for confirmed labels; the report line prints it meanwhile.
test('Spiro: finds the clear round mounds, near the top, in time', () => {
  const { labels } = JSON.parse(readFileSync('tests/fixtures/spiro-labels.json', 'utf8'));
  const g = loadSpiro();
  const t = performance.now();
  const c = runPipeline(g);
  const ms = performance.now() - t;
  type L = { id: string; x: number; y: number; radiusM: number };
  const near = (k: { x: number; y: number }, l: L, pad = 0) => Math.hypot(k.x - l.x, k.y - l.y) <= Math.max(l.radiusM, 15) + pad;
  const rank = (id: string) => c.findIndex((k) => near(k, labels.find((l: L) => l.id === id)));
  const falseHits = c.filter((k) => !labels.some((l: L) => near(k, l, 40))).length;
  console.log(JSON.stringify({ ms: Math.round(ms), candidates: c.length, rankA: rank('small-a'), rankB: rank('small-b'), falseHits }));
  expect(ms).toBeLessThan(4000);
  expect(rank('small-a')).toBeGreaterThanOrEqual(0);
  expect(rank('small-a')).toBeLessThan(3);
  expect(rank('small-b')).toBeGreaterThanOrEqual(0);
  expect(rank('small-b')).toBeLessThan(10);
});

test('a mound cut by the scan edge is dropped', () => {
  const g = flat(200, 200);
  dome(g, 6, 100, 15, 1.5); // centre 6 m from the west edge
  dome(g, 120, 100, 15, 1.5);
  const c = runPipeline(g);
  expect(c).toHaveLength(1);
  expect(c[0].x - g.x0).toBeGreaterThan(100);
});

test('rough ground with no real mounds gives no candidates', () => {
  const g = flat(400, 400);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  for (let i = 0; i < g.data.length; i++) g.data[i] += rnd() * 0.6;
  const c = runPipeline(g);
  expect(c).toEqual([]);
});
