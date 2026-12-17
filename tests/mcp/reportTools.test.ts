// @vitest-environment node
import { mkdtempSync, mkdirSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzlibSync } from 'fflate';
import { JobManager, type TileRunner } from '../../mcp/jobs';
import { createTools, CHAT_IMAGE_BUDGET } from '../../mcp/tools';
import { createReportTools, type ReportDeps } from '../../mcp/report/tools';
import { aerialUrlForArea, aerialUrlForWindow } from '../../mcp/aerial';
import { pickId } from '../../mcp/pickId';
import { MARK } from '../../mcp/overview';
import { pickWindow } from '../../mcp/lidarViews';
import { raster } from '../../mcp/png';
import type { ReportData } from '../../mcp/report/data';
import { DecisionStore } from '../../mcp/decisions';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey } from '../../mcp/surveyFile';
import type { LiveServer } from '../../mcp/live/server';

// Made-up ground: a small box with no known site in it.
const AREA = { west: -100.05, south: 30.0, east: -100.0, north: 30.05 };
const POLICY = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'";

const runner: TileRunner = async (tile) => {
  const lng = (tile.core[0] + tile.core[2]) / 2, lat = (tile.core[1] + tile.core[3]) / 2;
  return {
    candidates: [{ lat, lng, outline: [[lng, lat]], score: 60 + tile.idx, height_m: 0.9, diameter_m: 18, evidence: ['Round rise', 'Sharp edge'], alt: 'Sand dune' }],
    sources: ['TEST_Lidar_2018'],
  };
};

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
const WIN = { zone: 14, x0: 500000, y0: 3900000, cell: 1, w: 8, h: 8, ringFrac: 0.2 };
const layer = (v: number) => new Uint8ClampedArray(64).fill(v);
// A made-up 3DEP project name.
const MADE_UP_POINTS = { n: 2, halfM: 75, riseM: 4, dataset: 'XX_Sampleville_2020', year: 2020, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' };
const fakePanels = () => vi.fn(async () => ({ panels: { w: 8, h: 8, hillshade: layer(120), open: layer(90), contours: layer(200) }, win: WIN }));

const setup = (over: Partial<ReportDeps> & { ensureServer?: () => Promise<LiveServer> } = {}) => {
  const d = mkdtempSync(join(tmpdir(), 'klidar-report-'));
  const jobs = new JobManager(d, runner, { concurrency: 3, retries: 0 });
  const views = vi.fn(async () => raster(12, 6, [90, 90, 90]));
  const surface = vi.fn(async () => ({ w: 4, h: 4, cellM: 10, riseM: 0.7, z: 'AAAAAAAAAAAAADIAPAAAAAAANwBGAAAAAAAAAAAAAAA=' }));
  const open = vi.fn(async () => {});
  const points = vi.fn(async () => ({ n: 2, halfM: 75, riseM: 4, dataset: 'TEST_Lidar_2018', year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' }));
  const panels = fakePanels();
  const aerial = vi.fn(async () => JPEG as Uint8Array | null);
  const deps: ReportDeps = { views, surface, open, points, panels, aerial, ...over };
  const decisions = new DecisionStore(jobs);
  const surveys = new SurveyManager(d, jobs, { areasAtOnce: 2 });
  const tools = { ...createTools(jobs, { ...deps, decisions }), ...createReportTools({ jobs, surveys, decisions, ...deps }) };
  return { d, jobs, surveys, views, surface, open, points, panels, aerial, decisions, tools };
};
const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');

async function scanned(over: Parameters<typeof setup>[0] = {}, name = 'Demo ground') {
  const s = setup(over);
  const r = await s.tools.scan_area.handler({ ...AREA, name });
  const id = /job ([^\s:]+)/.exec(textOf(r))![1];
  await s.jobs.idle(id);
  return { ...s, id };
}

const pageOf = (d: string, id: string) => readFileSync(join(d, id, 'report.html'), 'utf8');
const dataOf = (html: string): ReportData => JSON.parse(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)![1]);

/** Pixels of an 8-bit RGB PNG with no filtering, as mcp/png.ts writes them. */
function pixels(png: Uint8Array): { w: number; h: number; rgb: Uint8Array } {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let o = 8, w = 0, h = 0;
  const idat: Uint8Array[] = [];
  while (o < png.length) {
    const len = dv.getUint32(o), type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    const body = png.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); }
    if (type === 'IDAT') idat.push(body);
    o += 12 + len;
  }
  const all = new Uint8Array(idat.reduce((s, b) => s + b.length, 0));
  let k = 0;
  for (const b of idat) { all.set(b, k); k += b.length; }
  const raw = unzlibSync(all), rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) rgb.set(raw.subarray(y * (w * 3 + 1) + 1, (y + 1) * (w * 3 + 1)), y * w * 3);
  return { w, h, rgb };
}
const markCount = (png: Uint8Array) => {
  const { rgb } = pixels(png);
  let n = 0;
  for (let i = 0; i < rgb.length; i += 3) if (rgb[i] === MARK[0] && rgb[i + 1] === MARK[1] && rgb[i + 2] === MARK[2]) n++;
  return n;
};
const fromDataUrl = (u: string) => new Uint8Array(Buffer.from(u.slice(u.indexOf(',') + 1), 'base64'));

describe('write_report and the new page', () => {
  it('write_report saves report.html built by the new page', async () => {
    const { tools, id, d, jobs } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 3 });
    const html = pageOf(d, id);
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain('id="data"');
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${POLICY}">`);
    expect(html).not.toMatch(/https?:\/\//);
    const data = dataOf(html);
    const cands = jobs.candidates(id);
    expect(data.kind).toBe('scan');
    expect(data.id).toBe(id);
    expect(data.picks).toHaveLength(cands.length);
    expect(data.picks[0].id).toBe(pickId(id, cands[0]));
    expect(Object.keys(data.details)).toEqual(cands.slice(0, 3).map((c) => pickId(id, c)));
    const first = data.details[pickId(id, cands[0])];
    expect(first.evidence).toEqual(['Round rise', 'Sharp edge']);
    expect(first.ringFrac).toBe(0.2);
    for (const k of ['hillshade', 'open', 'contours'] as const) expect(first.panels![k]).toMatch(/^data:image\/png;base64,/);
    expect(pixels(fromDataUrl(first.panels!.contours)).rgb[0]).toBe(200);
    expect(first.aerial).toMatch(/^data:image\/jpeg;base64,/);
    expect(data.overviewAerial).toMatch(/^data:image\/jpeg;base64,/);
    expect(data.reasons.map((r) => r.key)).toEqual(['pond', 'pad', 'well', 'mine', 'road', 'natural', 'tree', 'pit', 'fence', 'artifact', 'other']);
  });

  it('write_report on an area scan writes into its folder inside the survey', async () => {
    const { tools, d, jobs } = setup();
    const surveys = new SurveyManager(d, jobs);
    // Made-up ground: one area, the same test box.
    const p = parseSurvey(JSON.stringify({ name: 'Demo survey', areas: [{ name: 'Spot', ...AREA }] }));
    if ('error' in p) throw new Error(p.error);
    const s = surveys.start(p.data);
    await surveys.idle(s.id);
    const area = surveys.get(s.id)!.areas[0].jobId!;
    expect(jobs.candidates(area).length).toBeGreaterThan(0);
    const r = await tools.write_report.handler({ job_id: area, top: 1 });
    expect(r.isError).toBeFalsy();
    expect(existsSync(join(jobs.folder(area), 'report.html'))).toBe(true);
    expect(jobs.folder(area)).toBe(join(surveys.areasDir(s.id), area));
    expect(existsSync(join(d, area))).toBe(false);
  });

  it('the overview in the page has no mark colour but overview.png still has', async () => {
    const { tools, id, d } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 3 });
    const data = dataOf(pageOf(d, id));
    expect(markCount(new Uint8Array(readFileSync(join(d, id, 'overview.png'))))).toBeGreaterThan(0);
    expect(markCount(fromDataUrl(data.overview))).toBe(0);
    const ov = pixels(fromDataUrl(data.overview));
    expect(data.aspect).toBeCloseTo(ov.h / ov.w, 6);
  });

  it('asks for the overview aerial at the overview size and each pick\'s aerial for its panel window', async () => {
    const { tools, id, d, aerial, jobs } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 2 });
    const ov = pixels(fromDataUrl(dataOf(pageOf(d, id)).overview));
    const cands = jobs.candidates(id);
    const folder = join(d, id);
    expect(aerial).toHaveBeenCalledWith(folder, 'overview', aerialUrlForArea(cands.length ? jobs.get(id)!.area : AREA, ov.w, ov.h));
    for (const c of cands.slice(0, 2)) expect(aerial).toHaveBeenCalledWith(folder, pickId(id, c), aerialUrlForWindow(pickWindow(c)));
    expect(aerial).toHaveBeenCalledTimes(3);
  });

  it('panels that resolve slower than aerialBudgetMs still get their aerial', async () => {
    const slow = vi.fn(() => new Promise<{ panels: { w: number; h: number; hillshade: Uint8ClampedArray; open: Uint8ClampedArray; contours: Uint8ClampedArray }; win: typeof WIN }>((done) => setTimeout(() => done({ panels: { w: 8, h: 8, hillshade: layer(1), open: layer(2), contours: layer(3) }, win: WIN }), 900)));
    // Panels arrive well after the aerial budget has run out; the photos were asked for at the start.
    const { tools, id, d } = await scanned({ panels: slow, aerialBudgetMs: 400 });
    await tools.write_report.handler({ job_id: id, top: 3 });
    const data = dataOf(pageOf(d, id));
    expect(Object.keys(data.details)).toHaveLength(3);
    for (const det of Object.values(data.details)) {
      expect(det.panels).toBeDefined();
      expect(det.aerial).toMatch(/^data:image\/jpeg;base64,/);
    }
  });

  it('aerial photos kept in the folder are used even when the budget has run out', async () => {
    const aerial = vi.fn(async () => null);
    const { tools, id, d, jobs } = await scanned({ aerial, aerialBudgetMs: 0 });
    const c = jobs.candidates(id)[0];
    mkdirSync(join(d, id, 'aerial'), { recursive: true });
    writeFileSync(join(d, id, 'aerial', `${pickId(id, c)}.jpg`), JPEG);
    writeFileSync(join(d, id, 'aerial', 'overview.jpg'), JPEG);
    await tools.write_report.handler({ job_id: id, top: 2 });
    const data = dataOf(pageOf(d, id));
    expect(data.overviewAerial).toMatch(/^data:image\/jpeg;base64,/);
    expect(data.details[pickId(id, c)].aerial).toMatch(/^data:image\/jpeg;base64,/);
    expect(data.details[pickId(id, jobs.candidates(id)[1])].aerial).toBeUndefined();
  });

  it('a pick\'s aerial window is the window its panels are read for', () => {
    const c = { lat: 35.2, lng: -98.34, diameter_m: 18 };
    const w = pickWindow(c);
    expect(w.cell).toBe(1);
    expect(w.ringFrac).toBeCloseTo(18 / w.w, 9);
    expect(w.w).toBeGreaterThanOrEqual(160);
    expect(pickWindow({ ...c, diameter_m: 120 }).w).toBeGreaterThan(w.w);
  });

  it('aerial that fails leaves the report written', async () => {
    const aerial = vi.fn(async () => null);
    const { tools, id, d } = await scanned({ aerial });
    const r = await tools.write_report.handler({ job_id: id, top: 3 });
    expect(r.isError).toBeFalsy();
    const data = dataOf(pageOf(d, id));
    expect(data.overviewAerial).toBeUndefined();
    for (const det of Object.values(data.details)) expect(det.aerial).toBeUndefined();
    expect(Object.values(data.details)[0].panels).toBeDefined();
  });

  it('aerial slower than the budget is left out', async () => {
    const aerial = vi.fn(() => new Promise<Uint8Array | null>((done) => setTimeout(() => done(JPEG), 4000)));
    const { tools, id, d } = await scanned({ aerial, aerialBudgetMs: 100 });
    let late = false;
    const timer = setTimeout(() => { late = true; }, 2500);
    await tools.write_report.handler({ job_id: id, top: 3 });
    clearTimeout(timer);
    expect(late).toBe(false);
    const data = dataOf(pageOf(d, id));
    expect(data.overviewAerial).toBeUndefined();
    for (const det of Object.values(data.details)) expect(det.aerial).toBeUndefined();
  });

  it('coordinates false writes no coordinate', async () => {
    const { tools, id, d, jobs } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 3, coordinates: false });
    const html = pageOf(d, id);
    const data = dataOf(html);
    expect(data.coordinates).toBe(false);
    for (const c of jobs.candidates(id)) {
      expect(html).not.toContain(c.lat.toFixed(3));
      expect(html).not.toContain(c.lng.toFixed(3));
    }
    for (const det of Object.values(data.details)) expect(det.coords).toBeUndefined();
  });

  it('coordinates false leaves out the dataset name of each pick\'s points too', async () => {
    const { tools, id, d, jobs } = await scanned({ points: vi.fn(async () => ({ ...MADE_UP_POINTS })) });
    await tools.write_report.handler({ job_id: id, top: 3, coordinates: false });
    const html = pageOf(d, id);
    expect(html).not.toContain('"coords"');
    expect(html).not.toContain('"dataset"');
    expect(html).not.toContain('XX_Sampleville_2020');
    for (const c of jobs.candidates(id)) {
      expect(html).not.toContain(c.lat.toFixed(3));
      expect(html).not.toContain(c.lng.toFixed(3));
    }
    const dets = Object.values(dataOf(html).details);
    expect(dets.length).toBe(3);
    for (const det of dets) {
      expect(det.points).toBeDefined();
      expect(det.points!.year).toBe(2020);
    }
  });

  it('coordinates on keeps the dataset name', async () => {
    const { tools, id, d } = await scanned({ points: vi.fn(async () => ({ ...MADE_UP_POINTS })) });
    await tools.write_report.handler({ job_id: id, top: 1 });
    expect(Object.values(dataOf(pageOf(d, id)).details)[0].points!.dataset).toBe('XX_Sampleville_2020');
  });

  it('coordinates are in the page by default, for the detailed picks', async () => {
    const { tools, id, d, jobs } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 2 });
    const data = dataOf(pageOf(d, id));
    const c = jobs.candidates(id)[0];
    expect(data.coordinates).toBe(true);
    expect(data.details[pickId(id, c)].coords).toEqual([c.lat, c.lng]);
  });

  it('a pick whose lidar cannot be read keeps its evidence and has no panels or surface', async () => {
    const panels = vi.fn(async (c: { rank: number }) => (c.rank === 2 ? null : { panels: { w: 8, h: 8, hillshade: layer(1), open: layer(2), contours: layer(3) }, win: WIN }));
    const { tools, id, d, jobs, surface } = await scanned({ panels });
    await tools.write_report.handler({ job_id: id, top: 3 });
    const data = dataOf(pageOf(d, id));
    const second = data.details[pickId(id, jobs.candidates(id)[1])];
    expect(second.evidence).toEqual(['Round rise', 'Sharp edge']);
    expect(second.panels).toBeUndefined();
    expect(second.aerial).toBeUndefined();
    expect(second.surface).toBeUndefined();
    expect(surface).toHaveBeenCalledTimes(2);
  });

  it('lidar panels that never arrive are left out and the report is still written', async () => {
    const panels = vi.fn(() => new Promise<null>(() => {}));
    const { tools, id, d } = await scanned({ panels, sheetTimeoutMs: 30 });
    const t0 = Date.now();
    await tools.write_report.handler({ job_id: id, top: 3 });
    expect(Date.now() - t0).toBeLessThan(2000);
    const data = dataOf(pageOf(d, id));
    for (const det of Object.values(data.details)) expect(det.panels).toBeUndefined();
  });
});

// The cases below moved here from tools.test.ts with write_report and open_report.
describe('write_report and open_report', () => {
  it('write_report saves a markdown report, an overview and candidate sheets in the job folder', async () => {
    const { tools, id, d } = await scanned();
    const r = await tools.write_report.handler({ job_id: id, top: 3 });
    const folder = join(d, id);
    expect(textOf(r)).toContain(folder);
    expect(r.content.some((c) => c.type === 'image')).toBe(true);
    const md = readFileSync(join(folder, 'report.md'), 'utf8');
    expect(md).toMatch(/possib/i);
    expect(md).not.toMatch(/confirmed (mound|site)/i);
    expect(md).toMatch(/private/i);
    expect(existsSync(join(folder, 'overview.png'))).toBe(true);
    expect(readdirSync(join(folder, 'sheets')).sort()).toEqual(['candidate-1.png', 'candidate-2.png', 'candidate-3.png']);
  });

  it('write_report puts the report and the top sheets in the chat as well as on disk', async () => {
    const { tools, id } = await scanned();
    const r = await tools.write_report.handler({ job_id: id, top: 4, show: 2 });
    const t = textOf(r);
    expect(t).toMatch(/# KLIDAR area scan: Demo ground/);
    expect(t).toMatch(/\| Rank \| Score \|/);
    expect(t).toMatch(/report\.html/);
    // The overview plus two sheets; the other two sheets are on disk only.
    expect(r.content.filter((c) => c.type === 'image')).toHaveLength(3);
    expect(t).toMatch(/Possibility #1/);
  });

  it('pictures sent to the chat stay inside a size budget; the full ones are on disk', async () => {
    // Noisy sheets that compress badly, like real hillshade.
    const noisy = () => { const r = raster(700, 500); let v = 12345; for (let i = 0; i < r.rgb.length; i++) { v ^= v << 13; v ^= v >>> 17; v ^= v << 5; r.rgb[i] = v & 255; } return r; };
    const { tools, id, d } = await scanned({ views: async () => noisy() });
    const r = await tools.write_report.handler({ job_id: id, top: 6, show: 6 });
    const imgs = r.content.filter((c) => c.type === 'image') as { data: string }[];
    expect(imgs.reduce((s, i) => s + i.data.length, 0)).toBeLessThanOrEqual(CHAT_IMAGE_BUDGET);
    expect(imgs.length).toBeGreaterThanOrEqual(1);
    expect(imgs.length).toBeLessThan(7);
    expect(readdirSync(join(d, id, 'sheets'))).toHaveLength(6);
    expect(textOf(r)).toMatch(/more sheets are in/);
  });

  it('write_report saves a self-contained interactive page', async () => {
    const { tools, id, d, surface } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 3 });
    const html = pageOf(d, id);
    expect(html).toMatch(/^<!doctype html>/i);
    // Nothing is loaded from the network: no links out, no remote scripts, styles, fonts or images.
    expect(html).not.toMatch(/(src|href)\s*=\s*["']?\s*(https?:)?\/\//i);
    expect(html).not.toMatch(/@import|url\(\s*["']?https?:/i);
    expect(html).toMatch(/data:image\/png;base64,/);
    expect(html).toMatch(/possib/i);
    expect(html).not.toMatch(/confirmed (mound|site)/i);
    expect(surface).toHaveBeenCalledTimes(3);
    const data = dataOf(html);
    expect(data.picks).toHaveLength(9);
    expect(data.picks[0].rank).toBe(1);
    expect(data.details[data.picks[0].id].surface!.w).toBe(4);
    expect(data.details[data.picks[5].id]).toBeUndefined();
  });

  it('the page carries the lidar points of the top possibilities for a 3D view like the phone', async () => {
    const { tools, id, d, points } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 3 });
    const html = pageOf(d, id);
    expect(points).toHaveBeenCalledTimes(3);
    const data = dataOf(html);
    const first = data.details[data.picks[0].id];
    expect(first.points!.n).toBe(2);
    expect(first.points!.dataset).toBe('TEST_Lidar_2018');
    expect(data.details[data.picks[5].id]).toBeUndefined();
    expect(html).toMatch(/getContext\('webgl'/);
    expect(html).toMatch(/3D view of the lidar points/);
    expect(html).not.toMatch(/Relief in 3D/);
  });

  it('a point cloud kept in the scan folder is used when the points service gives nothing', async () => {
    const never = vi.fn(() => new Promise<null>(() => {}));
    const { tools, id, d, jobs } = await scanned({ points: never, pointsBudgetMs: 30 });
    const top = [...jobs.candidates(id)].sort((a, b) => a.rank - b.rank)[0];
    const dir = join(jobs.folder(id), 'cache', pickId(id, top));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'points.json'), JSON.stringify({ n: 7, halfM: 75, riseM: 4, dataset: 'TEST_Lidar_2018', year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' }));
    await tools.write_report.handler({ job_id: id, top: 2 });
    const data = dataOf(pageOf(d, id));
    expect(data.details[pickId(id, top)].points!.n).toBe(7);
    // The kept one is not asked for again; only the other pick is.
    expect(never).toHaveBeenCalledTimes(1);
  });

  it('a kept point cloud does not bring its lidar project name into a report written without coordinates', async () => {
    const { tools, id, d, jobs } = await scanned({ points: vi.fn(async () => null) });
    const top = [...jobs.candidates(id)].sort((a, b) => a.rank - b.rank)[0];
    const dir = join(jobs.folder(id), 'cache', pickId(id, top));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'points.json'), JSON.stringify(MADE_UP_POINTS));
    await tools.write_report.handler({ job_id: id, top: 1, coordinates: false });
    const html = pageOf(d, id);
    expect(dataOf(html).details[pickId(id, top)].points!.n).toBe(2);
    expect(html).not.toContain('Sampleville');
    expect(html).not.toContain('"dataset"');
  });

  it('point clouds read for a report are kept, so the next report does not ask again', async () => {
    const { tools, id, jobs, points } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 2 });
    expect(points).toHaveBeenCalledTimes(2);
    const top = [...jobs.candidates(id)].sort((a, b) => a.rank - b.rank)[0];
    expect(existsSync(join(jobs.folder(id), 'cache', pickId(id, top), 'points.json'))).toBe(true);
    await tools.write_report.handler({ job_id: id, top: 2 });
    expect(points).toHaveBeenCalledTimes(2);
  });

  it('a point cloud that arrives after the budget is still kept for the next report', async () => {
    const patch = { n: 5, halfM: 75, riseM: 4, dataset: 'TEST_Lidar_2018', year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' };
    const slow = vi.fn(() => new Promise<typeof patch>((done) => setTimeout(() => done(patch), 120)));
    const { tools, id, d, jobs } = await scanned({ points: slow, pointsBudgetMs: 30 });
    await tools.write_report.handler({ job_id: id, top: 1 });
    const top = [...jobs.candidates(id)].sort((a, b) => a.rank - b.rank)[0];
    expect(dataOf(pageOf(d, id)).details[pickId(id, top)].points).toBeUndefined();
    await new Promise((r) => setTimeout(r, 200));
    await tools.write_report.handler({ job_id: id, top: 1 });
    expect(dataOf(pageOf(d, id)).details[pickId(id, top)].points!.n).toBe(5);
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it('picks still waiting for their points when the wait ends are read in the background and kept', async () => {
    const patch = { n: 6, halfM: 75, riseM: 4, dataset: 'TEST_Lidar_2018', year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' };
    // Each read takes 60 ms and three run at once: with a 30 ms wait, none is in the file and the fourth has not started.
    const slow = vi.fn(() => new Promise<typeof patch>((done) => setTimeout(() => done(patch), 60)));
    const { tools, id, jobs } = await scanned({ points: slow, pointsBudgetMs: 30 });
    const picks = [...jobs.candidates(id)].sort((a, b) => a.rank - b.rank).slice(0, 4);
    expect(picks).toHaveLength(4);
    await tools.write_report.handler({ job_id: id, top: 4 });
    await vi.waitFor(() => {
      for (const c of picks) expect(existsSync(join(jobs.folder(id), 'cache', pickId(id, c), 'points.json'))).toBe(true);
    }, { timeout: 2000 });
    expect(slow).toHaveBeenCalledTimes(4);
  });

  it('points that are slow to arrive do not hold the report up', async () => {
    const never = vi.fn(() => new Promise<null>(() => {}));
    const { tools, id, d } = await scanned({ points: never, pointsBudgetMs: 30 });
    await tools.write_report.handler({ job_id: id, top: 2 });
    const data = dataOf(pageOf(d, id));
    const first = data.details[data.picks[0].id];
    expect(first.points).toBeUndefined();
    expect(first.surface!.w).toBe(4);
  });

  it('sheets are drawn a few at a time, not one after the other', async () => {
    let now = 0, most = 0;
    const views = vi.fn(async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 15)); now--; return raster(12, 6, [90, 90, 90]); });
    const { tools, id, d } = await scanned({ views });
    await tools.write_report.handler({ job_id: id, top: 6 });
    expect(views).toHaveBeenCalledTimes(6);
    expect(most).toBe(3);
    expect(readdirSync(join(d, id, 'sheets')).sort()).toEqual([1, 2, 3, 4, 5, 6].map((n) => `candidate-${n}.png`));
  });

  it('a sheet that never arrives is left out and the report is still written', async () => {
    const views = vi.fn((c: { rank: number }) => (c.rank === 2 ? new Promise<null>(() => {}) : Promise.resolve(raster(12, 6, [90, 90, 90]))));
    const { tools, id, d } = await scanned({ views, sheetTimeoutMs: 40 });
    const t0 = Date.now();
    const out = await tools.write_report.handler({ job_id: id, top: 3 });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(readdirSync(join(d, id, 'sheets')).sort()).toEqual(['candidate-1.png', 'candidate-3.png']);
    expect(existsSync(join(d, id, 'report.html'))).toBe(true);
    expect(textOf(out)).toMatch(/1 sheet could not be drawn in time/);
  });

  it('when every sheet stalls, the report stops asking after two rounds', async () => {
    const views = vi.fn(() => new Promise<null>(() => {}));
    const { tools, id } = await scanned({ views, sheetTimeoutMs: 30 });
    const out = await tools.write_report.handler({ job_id: id, top: 9 });
    expect(views.mock.calls.length).toBeLessThanOrEqual(6);
    expect(textOf(out)).toMatch(/9 sheets could not be drawn in time/);
  });

  it('the interactive page has no laws panel; the written report keeps the laws', async () => {
    const { tools, id, d } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 1 });
    const html = pageOf(d, id);
    // Pictures and pick ids are left out first: their letters and digits can spell "1168" or "arpa" by chance.
    const words = html.replace(/data:[a-z/]+;base64,[A-Za-z0-9+/=]+/g, '').replace(/"[0-9a-f]{12}"/g, '');
    expect(words).not.toMatch(/Laws and reporting|\b1168\b|\bARPA\b|Archaeological Resources/i);
    expect(html).toMatch(/possib/i);
    expect(readFileSync(join(d, id, 'report.md'), 'utf8')).toMatch(/law/i);
  });

  it('open_report opens the saved page, and asks for a report first when there is none', async () => {
    const { tools, id, d, open } = await scanned();
    const none = await tools.open_report.handler({ job_id: id });
    expect(none.isError).toBe(true);
    expect(open).not.toHaveBeenCalled();
    await tools.write_report.handler({ job_id: id, top: 1 });
    const r = await tools.open_report.handler({ job_id: id });
    expect(r.isError).toBeFalsy();
    expect(open).toHaveBeenCalledWith(join(d, id, 'report.html'));
  });

  it('open_report opens the served address', async () => {
    const reportUrl = vi.fn((id: string) => `http://127.0.0.1:5123/report/${id}?t=secret-token`);
    const ensureServer = vi.fn(async () => ({ reportUrl } as unknown as LiveServer));
    const { tools, id, open } = await scanned({ ensureServer });
    // No report.html is needed first.
    const r = await tools.open_report.handler({ job_id: id });
    expect(r.isError).toBeFalsy();
    expect(ensureServer).toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith(`http://127.0.0.1:5123/report/${id}?t=secret-token`);
    const t = textOf(r);
    expect(t).toMatch(/Opened the report/);
    expect(t).toMatch(/only reachable from this Mac/);
    expect(t).not.toContain('secret-token');
    expect(t).not.toContain('127.0.0.1');
  });

  it('open_report falls back to the file when the server cannot start', async () => {
    const ensureServer = vi.fn(async (): Promise<LiveServer> => { throw new Error('port in use'); });
    const { tools, id, d, open } = await scanned({ ensureServer });
    const none = await tools.open_report.handler({ job_id: id });
    expect(none.isError).toBe(true);
    expect(textOf(none)).toMatch(/write_report/);
    expect(open).not.toHaveBeenCalled();
    await tools.write_report.handler({ job_id: id, top: 1 });
    const r = await tools.open_report.handler({ job_id: id });
    expect(r.isError).toBeFalsy();
    expect(open).toHaveBeenCalledWith(join(d, id, 'report.html'));
    expect(textOf(r)).toMatch(/could not be started/);
  });

  it('write_report writes the decisions as they stand into the file', async () => {
    const { tools, id, d, jobs, decisions } = await scanned();
    const [a, b] = jobs.candidates(id);
    decisions.set(id, pickId(id, a), { decision: 'keep', note: 'Worth a second look' });
    decisions.set(id, pickId(id, b), { decision: 'reject', reason: 'pond' });
    await tools.write_report.handler({ job_id: id, top: 2 });
    const data = dataOf(pageOf(d, id));
    expect(data.picks.find((x) => x.id === pickId(id, a))).toMatchObject({ decision: 'keep' });
    expect(data.picks.find((x) => x.id === pickId(id, b))).toMatchObject({ decision: 'reject', reason: 'pond' });
    expect(data.details[pickId(id, a)].note).toBe('Worth a second look');
    expect(data.counts).toEqual({ reviewed: 2, keep: 1, unsure: 0, reject: 1 });
  });

  it('a page with awkward text in a job name cannot break out of its data block', async () => {
    const { tools, id, d } = await scanned({}, '</script><script>alert(1)</script>');
    await tools.write_report.handler({ job_id: id, top: 0 });
    const html = pageOf(d, id);
    expect(html).not.toMatch(/<script>alert/);
    expect(html.match(/<\/script>/g)).toHaveLength(2);
  });

  it('unknown job ids are tool errors, not crashes', async () => {
    const { tools } = setup();
    for (const name of ['write_report', 'open_report'] as const) {
      const r = await tools[name].handler({ job_id: 'nope' });
      expect(r.isError).toBe(true);
    }
  });
});

describe('write_showcase', () => {
  const ANON = 'Coordinates are left out, but someone who knows the ground could still match the aerial photo or the hillshade.';
  const showOf = (d: string, id: string) => readFileSync(join(d, id, 'showcase.html'), 'utf8');
  const chapters = (html: string) => (html.match(/<section class="chapter /g) ?? []).length;

  it('write_showcase writes showcase.html from the kept picks', async () => {
    const { tools, id, d, jobs, decisions, open } = await scanned();
    const cands = jobs.candidates(id);
    expect(cands.length).toBeGreaterThan(3);
    for (const c of [cands[0], cands[2], cands[3]]) decisions.set(id, pickId(id, c), { decision: 'keep' });
    decisions.set(id, pickId(id, cands[1]), { decision: 'reject', reason: 'pond' });
    const r = await tools.write_showcase.handler({ job_id: id });
    expect(r.isError).toBeFalsy();
    const file = join(d, id, 'showcase.html');
    expect(existsSync(file)).toBe(true);
    const html = showOf(d, id);
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).not.toMatch(/https?:\/\//);
    expect(chapters(html)).toBe(3);
    expect(html).not.toContain('NOT REVIEWED YET');
    const t = textOf(r);
    expect(t).toContain(file);
    expect(t).toMatch(/3 chapters/);
    expect(t).toMatch(/kept/);
    expect(open).toHaveBeenCalledWith(file);
  });

  it('with nothing kept it says the top five were used and are not reviewed', async () => {
    const { tools, id, d, jobs } = await scanned();
    expect(jobs.candidates(id).length).toBeGreaterThanOrEqual(5);
    const r = await tools.write_showcase.handler({ job_id: id, open: false });
    const t = textOf(r);
    expect(t).toMatch(/top five/);
    expect(t).toMatch(/not reviewed/);
    expect(t).toMatch(/5 chapters/);
    const html = showOf(d, id);
    expect(chapters(html)).toBe(5);
    expect(html).toContain('NOT REVIEWED YET');
  });

  it('the answer ends with the anonymity line when coordinates are off and not when they are on', async () => {
    const { tools, id } = await scanned();
    const off = textOf(await tools.write_showcase.handler({ job_id: id, open: false }));
    expect(off.trimEnd().endsWith(ANON)).toBe(true);
    const on = textOf(await tools.write_showcase.handler({ job_id: id, open: false, include_coordinates: true }));
    expect(on).not.toContain(ANON);
  });

  it('include_coordinates puts coordinates in the file', async () => {
    const { tools, id, d, jobs } = await scanned();
    const first = [...jobs.candidates(id)].sort((a, b) => b.score - a.score)[0];
    await tools.write_showcase.handler({ job_id: id, open: false });
    const off = showOf(d, id);
    for (const c of jobs.candidates(id)) {
      expect(off).not.toContain(c.lat.toFixed(3));
      expect(off).not.toContain(Math.abs(c.lng).toFixed(3));
    }
    expect(off).not.toContain('TEST_Lidar_2018');
    expect(off).not.toContain('Demo ground');
    await tools.write_showcase.handler({ job_id: id, open: false, include_coordinates: true });
    const on = showOf(d, id);
    expect(on).toContain(`${first.lat.toFixed(5)}, ${first.lng.toFixed(5)}`);
    expect(on).toContain('Demo ground');
  });

  it('a rule picks by score, limit and rank, and the doubts given by rank go to their picks', async () => {
    const { tools, id, d, jobs } = await scanned();
    const byScore = [...jobs.candidates(id)].sort((a, b) => b.score - a.score);
    const r = await tools.write_showcase.handler({ job_id: id, open: false, picks: { ranks: [byScore[1].rank, byScore[2].rank] }, doubts: { [String(byScore[2].rank)]: 'Could be a spoil heap from the old tank' }, title: 'Test ground' });
    expect(textOf(r)).toMatch(/2 chapters/);
    const html = showOf(d, id);
    expect(chapters(html)).toBe(2);
    expect(html).toContain('Could be a spoil heap from the old tank');
    expect(html).toContain('Test ground');
    const lim = await tools.write_showcase.handler({ job_id: id, open: false, picks: { min_score: 0, limit: 1 } });
    expect(textOf(lim)).toMatch(/1 chapter\b/);
    expect(chapters(showOf(d, id))).toBe(1);
  });

  it('a rule that matches nothing answers in words and writes nothing', async () => {
    const { tools, id, d, open } = await scanned();
    const r = await tools.write_showcase.handler({ job_id: id, picks: { min_score: 100 } });
    expect(textOf(r)).toMatch(/No possibility in this scan matches/);
    expect(existsSync(join(d, id, 'showcase.html'))).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('an empty scan answers in words and writes nothing', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-report-'));
    const jobs = new JobManager(d, async () => ({ candidates: [], sources: ['TEST_Lidar_2018'] }), { concurrency: 3, retries: 0 });
    const open = vi.fn(async () => {});
    const tools = createReportTools({ jobs, surveys: new SurveyManager(d, jobs), decisions: new DecisionStore(jobs), views: vi.fn(async () => null), open });
    const s = jobs.start(AREA, { name: 'Empty ground' });
    if ('error' in s) throw new Error(s.error);
    await jobs.idle(s.data.id);
    const r = await tools.write_showcase.handler({ job_id: s.data.id });
    expect(r.isError).toBeFalsy();
    expect(textOf(r)).toBe('This scan has no possibilities, so there is nothing to show.');
    expect(existsSync(join(d, s.data.id, 'showcase.html'))).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('the answer never carries a served address, and unknown jobs are tool errors', async () => {
    const { tools, id } = await scanned();
    const t = textOf(await tools.write_showcase.handler({ job_id: id, open: false }));
    expect(t).not.toMatch(/https?:\/\//);
    expect((await tools.write_showcase.handler({ job_id: 'nope' })).isError).toBe(true);
  });
});

describe('the report and showcase of a survey', () => {
  // Made-up ground: two 300 m circles, nowhere in particular. Each tile's picks sit near its north-west corner,
  // inside the circle; the first area's score higher than the second's.
  const nearCorner: TileRunner = async (t) => {
    const lat = t.core[3] - 300 / 111000, lng = t.core[0] + 300 / (111000 * Math.cos((t.core[3] * Math.PI) / 180));
    const top = t.core[1] < 30.05 ? 80 : 70;
    return {
      candidates: [
        { lat, lng, outline: [[lng, lat]], score: top, height_m: 1.2, diameter_m: 18, evidence: ['Round rise'], alt: 'Unknown' },
        { lat: lat - 0.0005, lng, outline: [[lng, lat]], score: top - 20, height_m: 0.8, diameter_m: 12, evidence: ['Low rise'], alt: 'Unknown' },
      ],
      sources: ['TEST_Lidar_2018'],
    };
  };

  async function surveyed(over: Partial<ReportDeps> = {}) {
    const d = mkdtempSync(join(tmpdir(), 'klidar-report-survey-'));
    const jobs = new JobManager(d, nearCorner, { concurrency: 2, retries: 0 });
    const surveys = new SurveyManager(d, jobs, { areasAtOnce: 2 });
    const open = vi.fn(async () => {});
    const panels = fakePanels();
    const aerial = vi.fn(async () => JPEG as Uint8Array | null);
    const decisions = new DecisionStore(jobs);
    const tools = createReportTools({ jobs, surveys, decisions, views: vi.fn(async () => null), panels, aerial, open, ...over });
    const parsed = parseSurvey(JSON.stringify({ name: 'Test survey', areas: [{ name: 'Spot 1', lat: 30.0, lng: -100.0, radius_m: 300 }, { name: 'Spot 2', lat: 30.1, lng: -100.0, radius_m: 300 }] }));
    if ('error' in parsed) throw new Error(parsed.error);
    const s = surveys.start(parsed.data);
    await surveys.idle(s.id);
    const lone = jobs.start(AREA, { name: 'Lone ground' });
    if ('error' in lone) throw new Error(lone.error);
    await jobs.idle(lone.data.id);
    return { d, jobs, surveys, decisions, tools, open, aerial, s: surveys.get(s.id)!, lone: lone.data.id, all: surveys.candidates(s.id) };
  }

  it('write_report with a survey_id writes survey.html', async () => {
    const { tools, surveys, s, all, jobs, aerial } = await surveyed();
    expect(all.length).toBe(4);
    const r = await tools.write_report.handler({ survey_id: s.id, top: 2 });
    expect(r.isError).toBeFalsy();
    const file = join(surveys.folder(s.id), 'survey.html');
    expect(existsSync(file)).toBe(true);
    const html = readFileSync(file, 'utf8');
    expect(html).toContain(`content="${POLICY}"`);
    expect(html).not.toMatch(/https?:\/\//);
    const data = dataOf(html);
    expect(data.kind).toBe('survey');
    expect(data.picks.map((p) => p.rank)).toEqual([1, 2, 3, 4]);
    expect(data.picks.map((p) => p.area)).toEqual([0, 1, 0, 1]);
    expect(Object.keys(data.details)).toEqual(all.slice(0, 2).map((c) => pickId(c.jobId, c)));
    expect(data.overviewAerial).toBeUndefined();
    expect((data.facts as { areas: { name: string }[] }).areas.map((a) => a.name)).toEqual(['Spot 1', 'Spot 2']);
    // Each pick's photo is kept in the folder of the scan it belongs to.
    for (const c of all.slice(0, 2)) expect(aerial).toHaveBeenCalledWith(jobs.folder(c.jobId), pickId(c.jobId, c), expect.any(String));
    expect(textOf(r)).toContain(file);
    expect(r.content.some((c) => c.type === 'image')).toBe(true);
    expect(existsSync(join(jobs.folder(all[0].jobId), 'report.html'))).toBe(false);
  });

  it('write_report with a survey_id and coordinates false has no coordinate and no dataset name', async () => {
    const { tools, surveys, s, all } = await surveyed({ points: vi.fn(async () => ({ ...MADE_UP_POINTS })) });
    const r = await tools.write_report.handler({ survey_id: s.id, top: 2, coordinates: false });
    expect(r.isError).toBeFalsy();
    const html = readFileSync(join(surveys.folder(s.id), 'survey.html'), 'utf8');
    expect(html).not.toContain('"coords"');
    expect(html).not.toContain('"dataset"');
    expect(html).not.toContain('XX_Sampleville_2020');
    for (const c of all) {
      expect(html).not.toContain(c.lat.toFixed(3));
      expect(html).not.toContain(c.lng.toFixed(3));
    }
    const data = dataOf(html);
    expect(data.coordinates).toBe(false);
    const dets = Object.values(data.details);
    expect(dets.length).toBe(2);
    for (const det of dets) {
      expect(det.points).toBeDefined();
      expect(det.points!.year).toBe(2020);
    }
  });

  it('write_showcase with a survey_id uses kept picks from every area', async () => {
    const { tools, surveys, s, all, decisions, open } = await surveyed();
    const a = all.find((c) => c.area === 'Spot 1')!, b = all.find((c) => c.area === 'Spot 2')!;
    decisions.set(a.jobId, pickId(a.jobId, a), { decision: 'keep' });
    decisions.set(b.jobId, pickId(b.jobId, b), { decision: 'keep' });
    const r = await tools.write_showcase.handler({ survey_id: s.id, doubts: { [String(b.overall)]: 'Could be a spoil heap' } });
    expect(r.isError).toBeFalsy();
    const file = join(surveys.folder(s.id), 'showcase.html');
    expect(existsSync(file)).toBe(true);
    const html = readFileSync(file, 'utf8');
    expect((html.match(/<section class="chapter /g) ?? []).length).toBe(2);
    expect(html).toContain('Could be a spoil heap');
    expect(html).toContain(`Survey of ${s.created.slice(0, 10)}`);
    expect(html).toContain('ALSO ON THIS SURVEY');
    expect(html).not.toContain('Test survey');
    expect(html).not.toContain('Spot 1');
    expect(textOf(r)).toMatch(/2 chapters/);
    expect(textOf(r)).toContain('every area');
    expect(open).toHaveBeenCalledWith(file);
  });

  it('giving both ids or neither is refused in words', async () => {
    const { tools, s, lone } = await surveyed();
    for (const name of ['write_report', 'open_report', 'write_showcase'] as const) {
      const both = await tools[name].handler({ job_id: lone, survey_id: s.id });
      expect(both.isError, name).toBe(true);
      expect(textOf(both)).toBe('Give either a job_id or a survey_id, not both.');
      const neither = await tools[name].handler({});
      expect(neither.isError, name).toBe(true);
      expect(textOf(neither)).toBe('Give a job_id for one scan or a survey_id for a survey.');
      const unknown = await tools[name].handler({ survey_id: 'no-such-survey' });
      expect(unknown.isError, name).toBe(true);
    }
  });

  it('open_report with a survey_id opens the served survey and never says its address', async () => {
    const { jobs, surveys, decisions, open, s } = await surveyed();
    const reportUrl = vi.fn((id: string) => `http://127.0.0.1:9/report/${id}?t=secret`);
    const tools = createReportTools({ jobs, surveys, decisions, views: vi.fn(async () => null), open, ensureServer: async () => ({ reportUrl }) as unknown as LiveServer });
    const r = await tools.open_report.handler({ survey_id: s.id });
    expect(r.isError).toBeFalsy();
    expect(open).toHaveBeenCalledWith(`http://127.0.0.1:9/report/${s.id}?t=secret`);
    expect(textOf(r)).not.toContain('secret');
    expect(textOf(r)).not.toMatch(/https?:\/\//);
  });
});
