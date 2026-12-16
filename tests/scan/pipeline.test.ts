import { readFileSync } from 'node:fs';
import { runPipeline, type ScanStep } from '../../src/scan/pipeline';
import { toCandidates } from '../../src/scan/candidates';
import { flat, tilted, dome, ditch, ridge, oval, damAcrossValley, loadSpiro, pad } from './synth';
import type { Grid } from '../../src/scan/grid';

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

// Seen at Spiro on 2026-12-14: the top scores sat in fields of low natural domes. Most of those
// domes are under the 0.4 m candidate height, so the old check, which only counted other
// candidates within 80 m, saw each flagged one as standing alone.
test('a small rise in a crowd of lower rises is marked as a likely pimple mound field', () => {
  const g = flat(400, 400);
  dome(g, 200, 200, 7, 0.7);
  // Twelve lower domes scattered unevenly within 150 m, each too low to be a candidate.
  const spots = [[110, 150], [140, 250], [165, 120], [230, 110], [280, 150], [300, 220], [270, 290], [215, 300], [150, 310], [95, 215], [250, 190], [175, 255]];
  for (const [x, y] of spots) dome(g, x, y, 6, 0.3);
  const crowded = runPipeline(g).find((k) => Math.hypot(k.x - (g.x0 + 200), k.y - (g.y0 - 200)) < 10)!;
  const alone = runPipeline(dome(flat(400, 400), 200, 200, 7, 0.7))[0];
  expect(alone.alt).toBe('Unknown');
  expect(crowded.alt).toBe('Pimple mound field');
  expect(crowded.score).toBeLessThanOrEqual(alone.score - 20);
  expect(crowded.evidence.some((e) => /similar low rises within 150 m/.test(e))).toBe(true);
});

test('a few low rises nearby do not mark a rise as a field', () => {
  const g = flat(400, 400);
  dome(g, 200, 200, 7, 0.7);
  for (const [x, y] of [[110, 150], [280, 150], [215, 300], [95, 215]]) dome(g, x, y, 6, 0.3);
  const c = runPipeline(g).find((k) => Math.hypot(k.x - (g.x0 + 200), k.y - (g.y0 - 200)) < 10)!;
  expect(c.alt).toBe('Unknown');
});

test('a larger mound among low rises is not called a pimple mound', () => {
  const g = flat(400, 400);
  dome(g, 200, 200, 20, 1.5);
  const spots = [[110, 150], [140, 250], [165, 120], [230, 110], [280, 150], [300, 220], [270, 290], [215, 300], [150, 310], [95, 215]];
  for (const [x, y] of spots) dome(g, x, y, 6, 0.3);
  const c = runPipeline(g).find((k) => Math.hypot(k.x - (g.x0 + 200), k.y - (g.y0 - 200)) < 10)!;
  expect(c.alt).toBe('Unknown');
});

test('the candidate cap can be raised for whole-tile scans', () => {
  const g = flat(900, 900);
  for (let i = 0; i < 30; i++) dome(g, 100 + (i % 6) * 140, 100 + Math.floor(i / 6) * 160, 12 + (i % 5) * 3, 1 + (i % 4) * 0.4);
  expect(runPipeline(g)).toHaveLength(20);
  expect(runPipeline(g, { maxCandidates: 60 })).toHaveLength(30);
});

// The large pass. Seen at Spiro on 2026-12-14: Craig Mound (9.8 m high, 86 m across, sides
// averaging 42% slope) and Brown Mound (4.0 m, 68 m, 16%) were dropped by the 60 m limit,
// while the natural swells around them were under 2.4 m with sides under 11%.
test('a tall, steep rise wider than 60 m is reported as a large rise', () => {
  const g = dome(flat(500, 500), 250, 250, 42, 6);
  const c = runPipeline(g).find((k) => Math.hypot(k.x - (g.x0 + 250), k.y - (g.y0 - 250)) < 15)!;
  expect(c).toBeTruthy();
  expect(c.diameterM).toBeGreaterThan(60);
  // Since 0.11.0 a large rise has no cap: it is scored on its own parts and a good one can pass 70.
  expect(c.score).toBeGreaterThan(70);
  expect(c.evidence.some((e) => /Score held/.test(e))).toBe(false);
  expect(c.evidence.some((e) => /larger than the usual 8 to 60 m/.test(e))).toBe(true);
  // Its size alone does not say who made it, so the label does not call it natural.
  expect(c.alt).toBe('Large rise, natural or built');
  expect(c.evidence.some((e) => /Steep sides/.test(e))).toBe(true);
  expect(c.components?.large).toBeDefined();
});

test('a broad gentle swell is not reported as a large rise', () => {
  const g = dome(flat(500, 500), 250, 250, 75, 2);
  expect(runPipeline(g).filter((k) => k.diameterM > 60)).toEqual([]);
});

test('a long embankment scores low as a large rise', () => {
  const g = ridge(flat(600, 600), 300, 300, 260, 50, 4);
  const big = runPipeline(g, { minScore: 0 }).filter((k) => k.diameterM > 60);
  for (const k of big) { expect(k.score).toBeLessThan(50); expect(k.alt).toBe('Terrace or berm'); }
});

test('large rises do not push small ones out of the list', () => {
  const g = dome(flat(500, 500), 150, 250, 42, 6);
  dome(g, 380, 250, 12, 1.5);
  const c = runPipeline(g);
  expect(c.some((k) => k.diameterM > 60)).toBe(true);
  expect(c.some((k) => k.diameterM < 40 && k.score >= 70)).toBe(true);
});

// Seen at Mound City (Ohio) on 2026-12-14: the mounds inside the enclosure are a cluster of rises
// under 30 m, so the crowd check called them a pimple mound field. Pimple mounds measured at
// Spiro were low and alike (neighbours' middle height 0.31 to 0.56 m); the mound group's
// neighbours were taller and uneven (0.61 to 1.07 m).
test('a group of taller, uneven mounds is not called a pimple mound field', () => {
  const g = flat(400, 400);
  dome(g, 200, 200, 8, 1.2);
  const spots: [number, number, number, number][] = [[110, 150, 8, 0.9], [140, 250, 9, 1.4], [165, 120, 7, 0.7], [230, 110, 10, 2.0], [280, 150, 8, 1.1],
    [300, 220, 9, 0.8], [270, 290, 7, 1.6], [215, 300, 8, 0.9], [150, 310, 10, 1.3], [95, 215, 8, 0.7]];
  for (const [x, y, r, h] of spots) dome(g, x, y, r, h);
  const c = runPipeline(g).find((k) => Math.hypot(k.x - (g.x0 + 200), k.y - (g.y0 - 200)) < 10)!;
  expect(c.alt).toBe('Unknown');
  expect(c.evidence.some((e) => /similar low rises/.test(e))).toBe(false);
});

// Seen at Spiro on 2026-12-14: the top two scores were 9 m bumps about 25 m from a county road,
// most likely fill or spoil.
test('a small rise beside a mapped road is marked as likely roadside fill', () => {
  const g = dome(flat(300, 300), 150, 150, 5, 0.7);
  const at = (c: ReturnType<typeof runPipeline>) => c.find((k) => Math.hypot(k.x - (g.x0 + 150), k.y - (g.y0 - 150)) < 10)!;
  const plain = at(runPipeline(g));
  // A road running east to west 25 m north of the rise.
  const road = { name: 'Co Rd E1175', line: [[g.x0, g.y0 - 125], [g.x0 + 300, g.y0 - 125]] as [number, number][] };
  const near = at(runPipeline(g, { roadsUtm: [road] }));
  expect(plain.alt).toBe('Unknown');
  expect(near.alt).toBe('Roadside fill or spoil');
  expect(near.score).toBeLessThanOrEqual(plain.score - 20);
  expect(near.evidence.some((e) => /Mapped road \d+ m away \(Co Rd E1175\)/.test(e))).toBe(true);
});

test('a road does not count against a rise far from it, or against a larger mound', () => {
  const small = dome(flat(300, 300), 150, 150, 5, 0.7);
  const far = { name: '', line: [[small.x0, small.y0 - 60], [small.x0 + 300, small.y0 - 60]] as [number, number][] };
  expect(runPipeline(small, { roadsUtm: [far] })[0].alt).toBe('Unknown');
  const big = dome(flat(300, 300), 150, 150, 14, 1.5);
  const close = { name: '', line: [[big.x0, big.y0 - 125], [big.x0 + 300, big.y0 - 125]] as [number, number][] };
  expect(runPipeline(big, { roadsUtm: [close] })[0].alt).toBe('Unknown');
});

test('a dip all the way round a rise adds to its score and is flagged as a possible feeder ring; a dip on one side is not noted', () => {
  const base = () => dome(flat(300, 300), 150, 150, 9, 0.5);
  const plain = runPipeline(base())[0];
  const ringed = runPipeline(ditch(base(), 150, 150, 10, 13, 0.4))[0];
  expect(ringed.score).toBeGreaterThan(plain.score);
  expect(ringed.evidence.some((e) => /Dip all the way round, 0\.\d m; cattle wear the same ring round a feeder/.test(e))).toBe(true);
  expect(ringed.components!.flags).toEqual(['ring-hollow']);
  expect(plain.components!.flags).toBeUndefined();
  // The same dip, but only on the west side.
  const half = base();
  for (let r = 0; r < half.h; r++) for (let c = 0; c < 150; c++) {
    const d = Math.hypot(c + 0.5 - 150, r + 0.5 - 150);
    if (d >= 10 && d <= 13) half.data[r * half.w + c] -= 0.4;
  }
  const oneSide = runPipeline(half)[0];
  expect(oneSide.evidence.some((e) => /Dip all the way round/.test(e))).toBe(false);
});

/** Lower every cell within radiusM of a point by depthM: a dug pit or hollow with a flat floor. */
function dig(g: Grid, cx: number, cy: number, radiusM: number, depthM: number): Grid {
  for (let r = 0; r < g.h; r++) for (let c = 0; c < g.w; c++) {
    if (Math.hypot(c + 0.5 - cx, r + 0.5 - cy) <= radiusM) g.data[r * g.w + c] -= depthM;
  }
  return g;
}

test('a rise standing in a dug hollow is marked as a rise in a pit or hollow and scores lower', () => {
  const plain = runPipeline(dome(flat(300, 300), 150, 150, 5, 0.7))[0];
  const inPit = runPipeline(dome(dig(flat(300, 300), 150, 150, 14, 0.5), 150, 150, 5, 0.7))
    .find((c) => Math.hypot(c.x - plain.x, c.y - plain.y) < 5)!;
  expect(plain.alt).toBe('Unknown');
  expect(inPit.alt).toBe('Rise in a pit or hollow');
  expect(inPit.score).toBeLessThanOrEqual(plain.score - 20);
  expect(inPit.evidence.join(' ')).toMatch(/Ground beside it sits 0\.\d m below its surroundings/);
});

test('a rise in pitted ground is marked down; one pit nearby or a ring ditch is not', () => {
  const base = () => dome(flat(300, 300), 150, 150, 8, 1);
  const at = (g: Grid, n: number) => {
    for (let k = 0; k < n; k++) dig(g, 150 + 42 * Math.cos(k * Math.PI / 3), 150 + 42 * Math.sin(k * Math.PI / 3), 7, 1.5);
    return g;
  };
  const centre = (cs: ReturnType<typeof runPipeline>) => cs.find((c) => Math.hypot(c.x - 150, c.y - (300 - 150)) < 6 || Math.hypot(c.x - plain.x, c.y - plain.y) < 6)!;
  const plain = runPipeline(base())[0];
  const pitted = centre(runPipeline(at(base(), 6)));
  expect(pitted.alt).toBe('Pitted or broken ground');
  expect(pitted.score).toBeLessThanOrEqual(plain.score - 12);
  expect(pitted.evidence.join(' ')).toMatch(/\d+% of the ground within 60 m is pitted or broken/);
  // A single borrow pit beside a mound is common and is not enough.
  const one = centre(runPipeline(at(base(), 1)));
  expect(one.alt).toBe('Unknown');
  expect(one.score).toBe(plain.score);
  // A ditch round the rise is neither a hollow nor pitted ground.
  const ringed = centre(runPipeline(ditch(base(), 150, 150, 10, 13, 0.4)));
  expect(ringed.alt).toBe('Unknown');
});

// Seen at Cahokia and Etowah on 2026-12-15: large mounds standing on shared raised ground were
// traced as one rise 230 to 510 m across, over the 200 m limit, so none of them was reported.
test('large mounds on shared raised ground are reported one by one', () => {
  const g = flat(700, 500);
  oval(g, 350, 250, 240, 130, 1.2);
  dome(g, 250, 250, 45, 6);
  dome(g, 450, 250, 45, 6);
  const big = runPipeline(g).filter((k) => k.diameterM > 60);
  for (const cx of [250, 450]) {
    const c = big.find((k) => Math.hypot(k.x - (g.x0 + cx), k.y - (g.y0 - 250)) < 15)!;
    expect(c).toBeTruthy();
    expect(c.diameterM).toBeLessThan(120);
    expect(c.alt).toBe('Large rise, natural or built');
  }
});

// Seen at Cahokia on 2026-12-15: a 2.3 m mound on the platform beside Monks Mound was split out
// correctly but its side slope read 0%, because the slope band was taken from the ground level
// of the whole rise and not from the part's own foot. It was dropped as too gentle.
test('a large mound standing on higher shared ground keeps its side slope', () => {
  const g = flat(800, 500);
  oval(g, 400, 250, 300, 140, 2.5);
  dome(g, 270, 250, 62, 4);
  dome(g, 530, 250, 62, 4);
  const big = runPipeline(g).filter((k) => k.diameterM > 60 && k.diameterM < 130);
  expect(big).toHaveLength(2);
  for (const c of big) expect(c.evidence.some((e) => /Steep sides: (1[0-9]|[2-9][0-9])%/.test(e))).toBe(true);
});

test('two joined domes that both tracers find are listed once each', () => {
  for (const [r1, h1, r2, h2, d] of [[15, 1.5, 15, 1.0, 26], [12, 1.2, 12, 1.2, 22], [20, 2, 14, 1, 30]]) {
    const g = flat(200, 200);
    dome(g, 100 - d / 2, 100, r1, h1); dome(g, 100 + d / 2, 100, r2, h2);
    const c = runPipeline(g, { maxCandidates: 400 });
    expect(c.length).toBe(2);
    expect(c.filter((k) => k.x < 100).length).toBe(1);
    expect(c.filter((k) => k.x > 100).length).toBe(1);
  }
});

test('two domes that touch but do not overlap are both listed', () => {
  const g = flat(200, 200);
  dome(g, 88, 100, 12, 1.2); dome(g, 112, 100, 12, 1);
  const c = runPipeline(g, { maxCandidates: 400 });
  expect(c.filter((k) => k.x < 100).length).toBe(1);
  expect(c.filter((k) => k.x > 100).length).toBe(1);
});

test('the same rise traced at two sizes is listed once, keeping its better reading', () => {
  const g = loadSpiro();
  const c = runPipeline(g, { maxCandidates: 100 });
  const same = (a: ScanCandidateLike, b: ScanCandidateLike) => Math.hypot(a.x - b.x, a.y - b.y) < Math.min(a.diameterM, b.diameterM) / 2;
  const isLarge = (k: ScanCandidateLike) => /Large rise/.test(k.alt);
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    if (isLarge(c[i]) !== isLarge(c[j])) continue;
    expect(same(c[i], c[j]), `${i} and ${j} are one rise`).toBe(false);
  }
});

test('mounds standing on a large platform are still listed beside it', () => {
  const g = flat(400, 400);
  dome(g, 200, 200, 45, 5); dome(g, 185, 200, 8, 1); dome(g, 220, 205, 8, 1);
  const c = runPipeline(g, { maxCandidates: 100 });
  expect(c.some((k) => /Large rise/.test(k.alt))).toBe(true);
});

test('mounds on top of a flat platform are listed with it: duplicates are only merged within a pass', () => {
  const g = flat(400, 400);
  pad(g, 200, 200, 90, 90, 3); dome(g, 185, 200, 8, 1); dome(g, 220, 210, 9, 1.2);
  const c = runPipeline(g, { maxCandidates: 100 });
  expect(c.filter((k) => /Large rise/.test(k.alt)).length).toBe(1);
  const onTop = c.filter((k) => !/Large rise/.test(k.alt) && k.diameterM < 30 && Math.hypot(k.x - 200, k.y - 200) < 45);
  expect(onTop.length).toBe(2);
});

type ScanCandidateLike = { x: number; y: number; diameterM: number; alt: string };

test('a repeat is dropped only when its centre is inside the smaller rise', async () => {
  const { dropRepeats } = await import('../../src/scan/pipeline');
  const a = { x: 0, y: 0, diameterM: 40 }, twin = { x: 5, y: 0, diameterM: 30 }, next = { x: 30, y: 0, diameterM: 20 };
  expect(dropRepeats([a, twin, next])).toEqual([a, next]);
});

test('every rise from a scan of domes carries the mound kind, and toCandidates keeps the kind', () => {
  const g = flat(200, 200);
  dome(g, 50, 50, 12, 1.5); dome(g, 140, 60, 10, 1.2); dome(g, 100, 150, 14, 1.8);
  const c = runPipeline(g);
  expect(c.length).toBeGreaterThan(0);
  for (const k of c) expect(k.kind).toBe('mound');
  const p = toCandidates([{ ...c[0], kind: 'platform' }], 15)[0];
  expect(p.kind).toBe('platform');
  expect(p.title).toBe('Possible platform mound');
});
