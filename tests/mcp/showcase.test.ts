// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Job, JobCandidate } from '../../mcp/jobs';
import type { Decision } from '../../mcp/decisions';
import { pickId } from '../../mcp/pickId';
import type { ReportDeps } from '../../mcp/report/tools';
import { MAX_CHAPTERS, ShowcaseEmpty, buildShowcaseData, choosePicks, mainDoubt, wordsFor } from '../../mcp/report/showcase';

// Made-up ground: a small round box with no known site in it.
const AREA = { west: -100.05, south: 30.0, east: -100.0, north: 30.05 };
const JOB: Job = {
  id: 'job-1', name: 'Hidden Creek', created: '2026-12-01T10:00:00.000Z', area: AREA, minScore: 50, engine: '0.8.1',
  state: 'done', tiles: 1, done: [0], failed: [], sources: [], overviewFactor: 1,
};
const DATE = '2026-12-01';
const parts = (p: number, m: number, r: number, h: number) => ({ persistence: p, match: m, roundness: r, height: h, penalties: [] });

function cand(rank: number, score: number, over: Partial<JobCandidate> = {}): JobCandidate {
  return {
    tile: 0, rank, score, lat: 30.01 + rank * 0.002, lng: -100.04 + rank * 0.002, outline: [], height_m: 0.9, diameter_m: 18.4,
    evidence: ['Rises 0.9 m', '18 m across', 'Seen at 3 of 3 scales', 'Dome match 80%'], alt: 'Unknown',
    components: parts(1, 0.8, 0.9, 0.7), ...over,
  };
}
const many = (n: number) => Array.from({ length: n }, (_, i) => cand(i + 1, 99 - i));
const keepAll = (list: JobCandidate[]) => (c: JobCandidate): Decision | undefined => (list.includes(c) ? { decision: 'keep', at: 'x' } : undefined);
const none = () => undefined;

const folder = () => mkdtempSync(join(tmpdir(), 'klidar-showcase-'));
const baseDeps = (over: Partial<ReportDeps> = {}): ReportDeps => ({ views: async () => null, panels: async () => null, aerial: async () => null, ...over });
const WIN = { zone: 14, x0: 500000, y0: 3900000, cell: 1, w: 8, h: 8, ringFrac: 0.2 };
const layer = (v: number) => new Uint8ClampedArray(64).fill(v);
const goodPanels = async () => ({ panels: { w: 8, h: 8, hillshade: layer(120), open: layer(90), contours: layer(200) }, win: WIN });

describe('choosePicks', () => {
  it('kept picks come best first and stop at 12', () => {
    const list = many(20);
    const shuffled = [...list].reverse();
    const r = choosePicks(shuffled, keepAll(list));
    expect(r.reviewed).toBe(true);
    expect(r.picks).toHaveLength(MAX_CHAPTERS);
    expect(r.picks.map((c) => c.rank)).toEqual(list.slice(0, 12).map((c) => c.rank));
    const some = choosePicks(list, keepAll([list[5], list[2]]), 'kept');
    expect(some.picks.map((c) => c.rank)).toEqual([3, 6]);
  });

  it('with nothing kept the top five are chosen and reviewed is false', () => {
    const r = choosePicks(many(9), none);
    expect(r.reviewed).toBe(false);
    expect(r.picks.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5]);
  });

  it('a kept rule with nothing kept behaves like no rule', () => {
    const r = choosePicks(many(9), none, 'kept');
    expect(r.reviewed).toBe(false);
    expect(r.picks.map((c) => c.rank)).toEqual([1, 2, 3, 4, 5]);
  });

  it('a rule of min_score 85 and limit 3 returns three picks at 85 or more', () => {
    const r = choosePicks(many(30), none, { min_score: 85, limit: 3 });
    expect(r.picks).toHaveLength(3);
    expect(r.picks.every((c) => c.score >= 85)).toBe(true);
    expect(r.reviewed).toBe(true);
    expect(choosePicks(many(30), none, { min_score: 50 }).picks).toHaveLength(MAX_CHAPTERS);
    expect(choosePicks(many(30), none, { ranks: [4, 2, 99] }).picks.map((c) => c.rank)).toEqual([2, 4]);
  });
});

describe('mainDoubt', () => {
  it('prefers the note, then the given text, then the look-alike, then the weakest part', () => {
    const c = cand(1, 70, { alt: 'Pond dam', components: parts(1, 0.8, 0.43, 0.9) });
    const note: Decision = { decision: 'keep', note: 'Looks like a spoil heap', at: 'x' };
    expect(mainDoubt(c, note, 'Given text')).toBe('Looks like a spoil heap');
    expect(mainDoubt(c, undefined, 'Given text')).toBe('Given text');
    expect(mainDoubt(c, undefined, undefined)).toBe('Flagged as a possible pond dam.');
    const plain = cand(1, 70, { components: parts(1, 0.8, 0.43, 0.9) });
    expect(mainDoubt(plain, undefined, undefined)).toBe('Roundness is the weak part, at 43%.');
    expect(mainDoubt(cand(1, 70, { components: parts(0.34, 0.8, 0.9, 0.9) }), undefined, undefined)).toBe('Scales is the weak part, at 34%.');
    expect(mainDoubt(cand(1, 70, { components: parts(1, 0.2, 0.9, 0.9) }), undefined, undefined)).toBe('Dome match is the weak part, at 20%.');
    expect(mainDoubt(cand(1, 70, { components: parts(1, 1, 0.9, 0.555) }), undefined, undefined)).toBe('Height is the weak part, at 56%.');
    expect(mainDoubt(cand(1, 70, { components: undefined }), undefined, undefined)).toBe('Too large to judge by shape alone.');
  });
});

describe('mainDoubt for other kinds', () => {
  it('is empty for a ring, group or ridge, and names flat-top match for a platform', async () => {
    const { RING_ALT, GROUP_ALT } = await import('../../src/scan/kinds');
    const { RIDGE_ALT } = await import('../../src/scan/ridges');
    for (const alt of [RING_ALT, GROUP_ALT, RIDGE_ALT]) expect(mainDoubt(cand(1, 70, { alt, components: undefined }), undefined, undefined)).toBe('');
    expect(mainDoubt(cand(1, 70, { kind: 'platform', components: parts(1, 0.2, 0.9, 0.9) }), undefined, undefined)).toBe('Flat-top match is the weak part, at 20%.');
    expect(mainDoubt(cand(1, 70, { kind: 'platform', components: parts(1, 0.9, 0.43, 0.9) }), undefined, undefined)).toBe('Solid footprint is the weak part, at 43%.');
  });
});

describe('wordsFor', () => {
  it('writes small counts in words and larger ones in digits', () => {
    expect(wordsFor(0)).toBe('Zero');
    expect(wordsFor(1)).toBe('One');
    expect(wordsFor(13)).toBe('Thirteen');
    expect(wordsFor(21)).toBe('Twenty-one');
    expect(wordsFor(100)).toBe('One hundred');
    expect(wordsFor(342)).toBe('Three hundred forty-two');
    expect(wordsFor(999)).toBe('Nine hundred ninety-nine');
    expect(wordsFor(15000)).toBe('15,000');
  });
});

describe('buildShowcaseData', () => {
  it('with coordinates off the data holds no latitude, longitude, area box, scan name, road name or well name', async () => {
    const list = [
      cand(1, 90, { evidence: ['Rises 1.2 m', 'Mapped road 12 m away (County Road 5)', 'State well record 40 m away: Well 7 of Hidden Creek', 'Fourth line'] }),
      cand(2, 70),
    ];
    const f = folder();
    const data = await buildShowcaseData(JOB, list, f, baseDeps({ panels: goodPanels }), { decisions: {}, coordinates: false });
    const json = JSON.stringify(data);
    expect(data.chapters[0].evidence).toEqual(['Rises 1.2 m', 'Mapped road 12 m away', 'State well record 40 m away']);
    expect(data.chapters[0].coords).toBeUndefined();
    expect(data.coordinates).toBe(false);
    expect(data.title).toBe(`Scan of ${DATE}`);
    for (const n of [AREA.west, AREA.south, AREA.east, AREA.north]) expect(json).not.toContain(n.toFixed(3));
    for (const c of list) { expect(json).not.toContain(c.lat.toFixed(3)); expect(json).not.toContain(c.lng.toFixed(3)); }
    expect(json).not.toMatch(/"(lat|lng)"/);
    for (const s of ['Hidden Creek', 'County Road', 'Well 7']) expect(json).not.toContain(s);
  });

  it('with coordinates on the scan name and each pick position are included', async () => {
    const list = [cand(1, 90)];
    const data = await buildShowcaseData(JOB, list, folder(), baseDeps(), { decisions: {}, coordinates: true });
    expect(data.title).toBe('Hidden Creek');
    expect(data.chapters[0].coords).toEqual([list[0].lat, list[0].lng]);
    const named = await buildShowcaseData(JOB, list, folder(), baseDeps(), { decisions: {}, coordinates: false, title: 'North field' });
    expect(named.title).toBe('North field');
  });

  it('leaves the point set dataset name out when coordinates are off and keeps it when on', async () => {
    const patch = { n: 2, halfM: 75, riseM: 4, dataset: 'XX_Sampleville_2020', year: 2020, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' };
    const deps = baseDeps({ points: async () => patch });
    const off = await buildShowcaseData(JOB, [cand(1, 90)], folder(), deps, { decisions: {}, coordinates: false });
    expect(JSON.stringify(off)).not.toContain('Sampleville');
    expect(off.chapters[0].points).toBeDefined();
    expect('dataset' in off.chapters[0].points!).toBe(false);
    expect(off.chapters[0].points!.year).toBe(2020);
    const on = await buildShowcaseData(JOB, [cand(1, 90)], folder(), deps, { decisions: {}, coordinates: true });
    expect(JSON.stringify(on)).toContain('XX_Sampleville_2020');
  });

  it('a chapter uses the point cloud the review page kept, without asking again', async () => {
    const c = cand(1, 90), f = folder();
    const dir = join(f, 'cache', pickId(JOB.id, c));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'points.json'), JSON.stringify({ n: 9, halfM: 75, riseM: 4, dataset: 'XX_Sampleville_2020', year: 2020, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' }));
    const points = vi.fn(async () => null);
    const data = await buildShowcaseData(JOB, [c], f, baseDeps({ points }), { decisions: {}, coordinates: false });
    expect(data.chapters[0].points!.n).toBe(9);
    expect(points).not.toHaveBeenCalled();
    // The dataset name is still left out with coordinates off.
    expect(JSON.stringify(data)).not.toContain('Sampleville');
  });

  it('a point cloud read for a chapter is kept for the report and the next showcase', async () => {
    const c = cand(1, 90), f = folder();
    const patch = { n: 4, halfM: 75, riseM: 4, dataset: 'TEST_Lidar_2018', year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' };
    const points = vi.fn(async () => patch);
    await buildShowcaseData(JOB, [c], f, baseDeps({ points }), { decisions: {}, coordinates: false });
    expect(JSON.parse(readFileSync(join(f, 'cache', pickId(JOB.id, c), 'points.json'), 'utf8')).n).toBe(4);
    await buildShowcaseData(JOB, [c], f, baseDeps({ points }), { decisions: {}, coordinates: false });
    expect(points).toHaveBeenCalledTimes(1);
  });

  it('a scan with no possibilities throws ShowcaseEmpty', async () => {
    await expect(buildShowcaseData(JOB, [], folder(), baseDeps(), { decisions: {}, coordinates: false })).rejects.toBeInstanceOf(ShowcaseEmpty);
  });

  it('a pick with no panels still becomes a chapter', async () => {
    const list = [cand(1, 90, { alt: 'Pond dam' })];
    const data = await buildShowcaseData(JOB, list, folder(), baseDeps({ panels: async () => null }), { decisions: {}, coordinates: false });
    expect(data.chapters).toHaveLength(1);
    const ch = data.chapters[0];
    expect(ch.hillshade).toBeUndefined();
    expect(ch.aerial).toBeUndefined();
    expect(ch.rank).toBe(1);
    expect(ch.n).toBe('01');
    expect(ch.doubt).toBe('Flagged as a possible pond dam.');
  });

  it('builds the numbers, sentence, chapters, rest and ledger', async () => {
    const list = many(13).map((c, i) => (i === 0 ? { ...c, height_m: 2.34, diameter_m: 40.4, evidence: ['Score held at 70'] } : c));
    list[1] = { ...list[1], diameter_m: 61.6, height_m: 1.1 };
    const decisions = { [pickId(JOB.id, list[2])]: { decision: 'keep' as const, at: 'x', note: 'My doubt' }, [pickId(JOB.id, list[0])]: { decision: 'keep' as const, at: 'x' } };
    const f = folder();
    // A hillshade cached for the pick, as the page server keeps it.
    mkdirSync(join(f, 'cache', pickId(JOB.id, list[6])), { recursive: true });
    writeFileSync(join(f, 'cache', pickId(JOB.id, list[6]), 'hillshade.png'), new Uint8Array([137, 80, 78, 71]));
    const aerial = vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff]) as Uint8Array | null);
    const points = vi.fn(async () => null);
    const data = await buildShowcaseData(JOB, list, f, baseDeps({ panels: goodPanels, aerial, points }), { decisions, coordinates: false });
    expect(data.sentence).toBe(`Thirteen rises picked by shape from 1 m lidar. ${list.filter((c) => c.score >= 60).length} score 60 or more.`);
    expect(data.band).toEqual({ possibilities: 13, strong: 13, top: 99, tallest: 2.3, widest: 62, classAB: 13 });
    expect(data.reviewed).toBe(true);
    expect(data.engine).toBe('0.8.1');
    expect(data.date).toBe(DATE);
    expect(data.chapters.map((c) => c.rank)).toEqual([1, 3]);
    expect(data.chapters[0].held).toBe(true);
    expect(data.chapters[1].held).toBe(false);
    expect(data.chapters[1].doubt).toBe('My doubt');
    expect(data.chapters[0].hillshade).toMatch(/^data:image\/png;base64,/);
    expect(data.chapters[0].aerial).toMatch(/^data:image\/jpeg;base64,/);
    expect(data.chapters[0]).toMatchObject({ d: 40, h: 2.3, ringFrac: 0.2, alt: 'Unknown', score: 99 });
    expect(data.hero).toMatch(/^data:image\/png;base64,/);
    expect(data.plate0.image).toBe(data.hero);
    expect(data.plate0.marks.map((m) => m.n)).toEqual([1, 2]);
    expect(data.plate0.marks[0].fx).toBeCloseTo((list[0].lng - AREA.west) / (AREA.east - AREA.west), 6);
    expect(data.plate0.marks[0].fy).toBeCloseTo((AREA.north - list[0].lat) / (AREA.north - AREA.south), 6);
    expect(data.rest.map((r) => r.rank)).toEqual(list.map((c) => c.rank).filter((r) => r !== 1 && r !== 3));
    expect(data.rest.find((r) => r.rank === 7)!.thumb).toMatch(/^data:image\/png;base64,/);
    expect(data.rest.find((r) => r.rank === 8)!.thumb).toBeUndefined();
    expect(data.ledger).toHaveLength(13);
    expect(data.ledger[0]).toEqual({ rank: 1, score: 99, d: 40, h: 2.3, alt: 'none' });
  });

  it('puts one rise in words as One and caps the rest at 24', async () => {
    const one = await buildShowcaseData(JOB, [cand(1, 80)], folder(), baseDeps(), { decisions: {}, coordinates: false });
    expect(one.sentence).toBe('One rise picked by shape from 1 m lidar. 1 score 60 or more.');
    const big = await buildShowcaseData(JOB, many(40), folder(), baseDeps(), { decisions: {}, coordinates: false });
    expect(big.chapters).toHaveLength(5);
    expect(big.rest).toHaveLength(24);
    expect(big.ledger).toHaveLength(40);
    expect(big.sentence.startsWith('40 ') || big.sentence.startsWith('Forty ')).toBe(true);
  });

  it('with no possibility over zero heights the band reads 0', async () => {
    const z = await buildShowcaseData(JOB, [cand(1, 40, { height_m: 0, diameter_m: 0 })], folder(), baseDeps(), { decisions: {}, coordinates: false });
    expect(z.band).toMatchObject({ tallest: 0, widest: 0, strong: 0 });
  });
});
