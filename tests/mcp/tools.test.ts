// @vitest-environment node
import { mkdtempSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner } from '../../mcp/jobs';
import { createTools, CHAT_IMAGE_BUDGET } from '../../mcp/tools';
import { raster } from '../../mcp/png';

const AREA = { west: -81.7657, south: 29.1849, east: -81.7142, north: 29.2301 };

const runner: TileRunner = async (tile) => {
  const lng = (tile.core[0] + tile.core[2]) / 2, lat = (tile.core[1] + tile.core[3]) / 2;
  return {
    candidates: [{ lat, lng, outline: [[lng, lat]], score: 60 + tile.idx, height_m: 0.9, diameter_m: 18, evidence: ['Round rise', 'Sharp edge'], alt: 'Sand dune' }],
    sources: ['FL_Test_2018'],
  };
};

const setup = () => {
  const d = mkdtempSync(join(tmpdir(), 'klidar-tools-'));
  const jobs = new JobManager(d, runner, { concurrency: 3, retries: 0 });
  const views = vi.fn(async () => raster(12, 6, [90, 90, 90]));
  const relief = vi.fn(async () => ({ n: 4, cellM: 10, z: [0, 0, 0, 0, 0, 50, 60, 0, 0, 55, 70, 0, 0, 0, 0, 0] }));
  const open = vi.fn(async () => {});
  const points = vi.fn(async () => ({ n: 2, halfM: 75, riseM: 4, dataset: 'FL_Test_2018', year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' }));
  return { d, jobs, views, relief, open, points, tools: createTools(jobs, { views, relief, open, points }) };
};
const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');

async function scanned() {
  const s = setup();
  const r = await s.tools.scan_area.handler({ ...AREA, name: 'Ocala' });
  const id = /job ([^\s:]+)/.exec(textOf(r))![1];
  await s.jobs.idle(id);
  return { ...s, id };
}

describe('MCP tools', () => {
  it('every tool is described, and none writes to Supabase', () => {
    const { tools } = setup();
    expect(Object.keys(tools).sort()).toEqual(['cancel_scan', 'candidate_views', 'list_candidates', 'list_jobs', 'open_report', 'rescan_area', 'resume_scan', 'scan_area', 'scan_status', 'write_report']);
    for (const t of Object.values(tools)) expect(t.description.length).toBeGreaterThan(20);
    const src = readFileSync(join(__dirname, '../../mcp/tools.ts'), 'utf8');
    expect(src).not.toMatch(/supabase/i);
  });

  it('scan_area starts a background job and says how long it will take', async () => {
    const { tools } = setup();
    const r = await tools.scan_area.handler({ ...AREA });
    expect(textOf(r)).toMatch(/job \S+/);
    expect(textOf(r)).toMatch(/9 tiles/);
    expect(textOf(r)).toMatch(/scan_status/);
  });

  it('scan_area reports a bad area as a tool error', async () => {
    const { tools } = setup();
    const r = await tools.scan_area.handler({ west: -100, south: 30, east: -98, north: 32 });
    expect(r.isError).toBe(true);
  });

  it('scan_status gives progress and the top possibilities', async () => {
    const { tools, id } = await scanned();
    const t = textOf(await tools.scan_status.handler({ job_id: id }));
    expect(t).toMatch(/9 of 9 tiles/);
    expect(t).toMatch(/done/i);
    expect(t).toContain('68');
    expect(t).toMatch(/possib/i);
  });

  it('scan_status spells out the tile counts and says the look-alike checks were reached', async () => {
    const { tools, id } = await scanned();
    const t = textOf(await tools.scan_status.handler({ job_id: id }));
    expect(t).toMatch(/Tiles: 9 scanned, 0 with no 1 m lidar, 0 could not be read, 0 to go/);
    expect(t).toMatch(/Look-alike checks: all reached/);
  });

  it('scan_status says nothing about look-alike checks on a scan saved before they were tracked', async () => {
    const { tools, jobs, id } = await scanned();
    delete jobs.get(id)!.skipped;
    const t = textOf(await tools.scan_status.handler({ job_id: id }));
    expect(t).not.toMatch(/Look-alike checks/);
  });

  it('scan_status gives the measured pace and time left while a scan runs', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-pace-'));
    let release = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    let n = 0;
    const slow: TileRunner = async (tile, o) => { if (++n > 3) await gate; else await new Promise((r) => setTimeout(r, 30)); return runner(tile, o); };
    const jobs = new JobManager(d, slow, { concurrency: 3, retries: 0 });
    const tools = createTools(jobs, { views: vi.fn(), relief: vi.fn(), open: vi.fn(), points: vi.fn() } as never);
    const r = await tools.scan_area.handler({ ...AREA });
    const id = /job ([^\s:]+)/.exec(textOf(r))![1];
    await new Promise((res) => setTimeout(res, 80));
    const t = textOf(await tools.scan_status.handler({ job_id: id }));
    expect(t).toMatch(/Tiles: 3 scanned, 0 with no 1 m lidar, 0 could not be read, 6 to go/);
    expect(t).toMatch(/Pace so far: [\d.]+ tiles a minute, about \d+ min left/);
    const pace = jobs.pace(id)!;
    expect(pace.perMin).toBeGreaterThan(0);
    release();
    await jobs.idle(id);
    expect(jobs.pace(id)).toBeNull();
    expect(textOf(await tools.scan_status.handler({ job_id: id }))).not.toMatch(/Pace so far/);
  });

  it('list_candidates filters by score and keeps the possibility wording', async () => {
    const { tools, id } = await scanned();
    const t = textOf(await tools.list_candidates.handler({ job_id: id, min_score: 65 }));
    expect(t.match(/^#\d+/gm)).toHaveLength(4);
    expect(t).toMatch(/possib/i);
    expect(t).not.toMatch(/confirmed (mound|site)/i);
  });

  it('candidate_views returns one PNG image per rank asked for', async () => {
    const { tools, id, views } = await scanned();
    const r = await tools.candidate_views.handler({ job_id: id, ranks: [1, 2] });
    const imgs = r.content.filter((c) => c.type === 'image') as { data: string; mimeType: string }[];
    expect(imgs).toHaveLength(2);
    expect(imgs[0].mimeType).toBe('image/png');
    expect(Buffer.from(imgs[0].data, 'base64').subarray(1, 4).toString()).toBe('PNG');
    expect(views).toHaveBeenCalledTimes(2);
  });

  it('candidate_views stops at the picture budget and says which ranks are left', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-tools-'));
    const jobs = new JobManager(d, runner, { concurrency: 3, retries: 0 });
    const noisy = () => { const r = raster(320, 220); let v = 999; for (let i = 0; i < r.rgb.length; i++) { v ^= v << 13; v ^= v >>> 17; v ^= v << 5; r.rgb[i] = v & 255; } return r; };
    const tools = createTools(jobs, { views: async () => noisy() });
    const id = /job ([^\s:]+)/.exec(textOf(await tools.scan_area.handler({ ...AREA })))![1];
    await jobs.idle(id);
    const r = await tools.candidate_views.handler({ job_id: id, ranks: [1, 2, 3, 4, 5, 6] });
    const imgs = r.content.filter((c) => c.type === 'image') as { data: string }[];
    expect(imgs.reduce((s, i) => s + i.data.length, 0)).toBeLessThanOrEqual(CHAT_IMAGE_BUDGET);
    expect(imgs.length).toBeGreaterThanOrEqual(1);
    expect(textOf(r)).toMatch(/Ask again for ranks? [\d, ]+/);
  });

  it('candidate_views refuses more than six at a time', async () => {
    const { tools, id } = await scanned();
    const r = await tools.candidate_views.handler({ job_id: id, ranks: [1, 2, 3, 4, 5, 6, 7] });
    expect(r.isError).toBe(true);
  });

  it('write_report saves a markdown report, an overview and candidate sheets in the job folder', async () => {
    const { tools, id, d } = await scanned();
    const r = await tools.write_report.handler({ job_id: id, top: 3 });
    const folder = join(d, id);
    expect(textOf(r)).toContain(folder);
    expect(r.content.some((c) => c.type === 'image')).toBe(true);
    const md = readFileSync(join(folder, 'report.md'), 'utf8');
    expect(md).toMatch(/possib/i);
    expect(md).not.toMatch(/confirmed (mound|site)/i);
    expect(md).toContain('872.05');
    expect(md).toMatch(/private/i);
    expect(existsSync(join(folder, 'overview.png'))).toBe(true);
    expect(readdirSync(join(folder, 'sheets')).sort()).toEqual(['candidate-1.png', 'candidate-2.png', 'candidate-3.png']);
  });

  it('write_report puts the report and the top sheets in the chat as well as on disk', async () => {
    const { tools, id } = await scanned();
    const r = await tools.write_report.handler({ job_id: id, top: 4, show: 2 });
    const t = textOf(r);
    expect(t).toMatch(/# KLIDAR area scan: Ocala/);
    expect(t).toMatch(/\| Rank \| Score \|/);
    expect(t).toMatch(/report\.html/);
    // The overview plus two sheets; the other two sheets are on disk only.
    expect(r.content.filter((c) => c.type === 'image')).toHaveLength(3);
    expect(t).toMatch(/Possibility #1/);
  });

  it('pictures sent to the chat stay inside a size budget; the full ones are on disk', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-tools-'));
    const jobs = new JobManager(d, runner, { concurrency: 3, retries: 0 });
    // Noisy sheets that compress badly, like real hillshade.
    const noisy = () => { const r = raster(700, 500); let v = 12345; for (let i = 0; i < r.rgb.length; i++) { v ^= v << 13; v ^= v >>> 17; v ^= v << 5; r.rgb[i] = v & 255; } return r; };
    const tools = createTools(jobs, { views: async () => noisy() });
    const id = /job ([^\s:]+)/.exec(textOf(await tools.scan_area.handler({ ...AREA })))![1];
    await jobs.idle(id);
    const r = await tools.write_report.handler({ job_id: id, top: 6, show: 6 });
    const imgs = r.content.filter((c) => c.type === 'image') as { data: string }[];
    expect(imgs.reduce((s, i) => s + i.data.length, 0)).toBeLessThanOrEqual(CHAT_IMAGE_BUDGET);
    expect(imgs.length).toBeGreaterThanOrEqual(1);
    expect(imgs.length).toBeLessThan(7);
    expect(readdirSync(join(d, id, 'sheets'))).toHaveLength(6);
    expect(textOf(r)).toMatch(/more sheets are in/);
  });

  it('write_report saves a self-contained interactive page', async () => {
    const { tools, id, d, relief } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 3 });
    const html = readFileSync(join(d, id, 'report.html'), 'utf8');
    expect(html).toMatch(/^<!doctype html>/i);
    // Nothing is loaded from the network: no links out, no remote scripts, styles, fonts or images.
    expect(html).not.toMatch(/(src|href)\s*=\s*["']?\s*(https?:)?\/\//i);
    expect(html).not.toMatch(/@import|url\(\s*["']?https?:/i);
    expect(html).toMatch(/data:image\/png;base64,/);
    expect(html).toMatch(/possib/i);
    expect(html).not.toMatch(/confirmed (mound|site)/i);
    expect(html).toMatch(/Keep the coordinates private/);
    expect(relief).toHaveBeenCalledTimes(3);
    const data = JSON.parse(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)![1]);
    expect(data.candidates).toHaveLength(9);
    expect(data.candidates[0].rank).toBe(1);
    expect(data.candidates[0].relief.n).toBe(4);
    expect(data.candidates[5].relief).toBeUndefined();
  });

  it('the page carries the lidar points of the top possibilities for a 3D view like the phone', async () => {
    const { tools, id, d, points } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 3 });
    const html = readFileSync(join(d, id, 'report.html'), 'utf8');
    expect(points).toHaveBeenCalledTimes(3);
    const data = JSON.parse(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)![1]);
    expect(data.candidates[0].points.n).toBe(2);
    expect(data.candidates[0].points.dataset).toBe('FL_Test_2018');
    expect(data.candidates[5].points).toBeUndefined();
    expect(html).toMatch(/getContext\('webgl'/);
    expect(html).toMatch(/Lidar points in 3D/);
  });

  it('points that are slow to arrive do not hold the report up', async () => {
    const s = setup();
    const never = vi.fn(() => new Promise<null>(() => {}));
    const tools = createTools(s.jobs, { views: s.views, relief: s.relief, points: never, pointsBudgetMs: 30 });
    const r = await tools.scan_area.handler({ ...AREA });
    const id = /job ([^\s:]+)/.exec(textOf(r))![1];
    await s.jobs.idle(id);
    await tools.write_report.handler({ job_id: id, top: 2 });
    const html = readFileSync(join(s.d, id, 'report.html'), 'utf8');
    const data = JSON.parse(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)![1]);
    expect(data.candidates[0].points).toBeUndefined();
    expect(data.candidates[0].relief.n).toBe(4);
  });

  it('sheets are drawn a few at a time, not one after the other', async () => {
    const s = setup();
    let now = 0, most = 0;
    const views = vi.fn(async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 15)); now--; return raster(12, 6, [90, 90, 90]); });
    const tools = createTools(s.jobs, { views, relief: s.relief });
    const r = await tools.scan_area.handler({ ...AREA });
    const id = /job ([^\s:]+)/.exec(textOf(r))![1];
    await s.jobs.idle(id);
    await tools.write_report.handler({ job_id: id, top: 6 });
    expect(views).toHaveBeenCalledTimes(6);
    expect(most).toBe(3);
    expect(readdirSync(join(s.d, id, 'sheets')).sort()).toEqual([1, 2, 3, 4, 5, 6].map((n) => `candidate-${n}.png`));
  });

  it('a sheet that never arrives is left out and the report is still written', async () => {
    const s = setup();
    const views = vi.fn((c: { rank: number }) => (c.rank === 2 ? new Promise<null>(() => {}) : Promise.resolve(raster(12, 6, [90, 90, 90]))));
    const tools = createTools(s.jobs, { views, relief: s.relief, sheetTimeoutMs: 40 });
    const r = await tools.scan_area.handler({ ...AREA });
    const id = /job ([^\s:]+)/.exec(textOf(r))![1];
    await s.jobs.idle(id);
    const t0 = Date.now();
    const out = await tools.write_report.handler({ job_id: id, top: 3 });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(readdirSync(join(s.d, id, 'sheets')).sort()).toEqual(['candidate-1.png', 'candidate-3.png']);
    expect(existsSync(join(s.d, id, 'report.html'))).toBe(true);
    expect(textOf(out)).toMatch(/1 sheet could not be drawn in time/);
    // The relief is not asked for when the lidar for that spot did not arrive.
    expect(s.relief).toHaveBeenCalledTimes(2);
  });

  it('when every sheet stalls, the report stops asking after two rounds', async () => {
    const s = setup();
    const views = vi.fn(() => new Promise<null>(() => {}));
    const tools = createTools(s.jobs, { views, relief: s.relief, sheetTimeoutMs: 30 });
    const r = await tools.scan_area.handler({ ...AREA });
    const id = /job ([^\s:]+)/.exec(textOf(r))![1];
    await s.jobs.idle(id);
    const out = await tools.write_report.handler({ job_id: id, top: 9 });
    expect(views.mock.calls.length).toBeLessThanOrEqual(6);
    expect(textOf(out)).toMatch(/9 sheets could not be drawn in time/);
  });

  it('the interactive page has no laws panel; the written report keeps the laws', async () => {
    const { tools, id, d } = await scanned();
    await tools.write_report.handler({ job_id: id, top: 1 });
    const html = readFileSync(join(d, id, 'report.html'), 'utf8');
    expect(html).not.toMatch(/Laws and reporting|1168|ARPA|Archaeological Resources/i);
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

  it('lists show each score as parts in percent when the scan gave them', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-tools-'));
    const parts: TileRunner = async (tile) => ({
      candidates: [{ lat: (tile.core[1] + tile.core[3]) / 2, lng: (tile.core[0] + tile.core[2]) / 2, outline: [], score: 71, height_m: 0.9, diameter_m: 18, evidence: [], alt: 'Unknown',
        components: { persistence: 1, match: 0.91, roundness: 0.8, height: 1, ditch: 0.5, penalties: [{ label: 'Pimple mound field', weight: 0.25 }] } }],
      sources: [],
    });
    const jobs = new JobManager(d, parts, { concurrency: 3, retries: 0 });
    const tools = createTools(jobs, { views: async () => null });
    const id = /job ([^\s:]+)/.exec(textOf(await tools.scan_area.handler({ ...AREA })))![1];
    await jobs.idle(id);
    const t = textOf(await tools.list_candidates.handler({ job_id: id }));
    expect(t).toMatch(/scales 100%, dome 91%, round 80%, height 100%, ring ditch 50%/);
    expect(t).toMatch(/Pimple mound field -25/);
  });

  it('a page with awkward text in a job name cannot break out of its data block', async () => {
    const s = setup();
    const r = await s.tools.scan_area.handler({ ...AREA, name: '</script><script>alert(1)</script>' });
    const id = /job ([^\s:]+)/.exec(textOf(r))![1];
    await s.jobs.idle(id);
    await s.tools.write_report.handler({ job_id: id, top: 0 });
    const html = readFileSync(join(s.d, id, 'report.html'), 'utf8');
    expect(html).not.toMatch(/<script>alert/);
    expect(html.match(/<\/script>/g)).toHaveLength(2);
  });

  it('resume_scan runs a stopped scan on to the end', async () => {
    const { tools, jobs } = setup();
    const r = await tools.scan_area.handler({ ...AREA });
    const id = /job ([^\s:]+)/.exec(textOf(r))![1];
    await tools.cancel_scan.handler({ job_id: id });
    await jobs.idle(id);
    const again = await tools.resume_scan.handler({ job_id: id });
    expect(again.isError).toBeFalsy();
    await jobs.idle(id);
    expect(jobs.get(id)!.state).toBe('done');
    expect(jobs.get(id)!.done).toHaveLength(9);
  });

  it('rescan_area starts a new scan of the same ground on the current engine and keeps the old one', async () => {
    const { tools, jobs, id } = await scanned();
    jobs.get(id)!.engine = '0.7.0';
    const r = await tools.rescan_area.handler({ job_id: id });
    expect(r.isError).toBeFalsy();
    const next = /job ([^\s:]+)/.exec(textOf(r))![1];
    expect(next).not.toBe(id);
    expect(textOf(r)).toContain('0.7.0');
    await jobs.idle(next);
    const a = jobs.get(id)!, b = jobs.get(next)!;
    expect(b.area).toEqual(a.area);
    expect(b.name).toBe(a.name);
    expect(b.minScore).toBe(a.minScore);
    expect(b.engine).not.toBe('0.7.0');
    expect(a.engine).toBe('0.7.0');
    expect(textOf(r)).not.toMatch(/\d{2}\.\d{4,}/);
  });

  it('rescan_area refuses a scan that is still running', async () => {
    const { tools } = setup();
    const r = await tools.scan_area.handler({ ...AREA });
    const id = /job ([^\s:]+)/.exec(textOf(r))![1];
    const again = await tools.rescan_area.handler({ job_id: id });
    expect(again.isError).toBe(true);
    expect(textOf(again)).toMatch(/still running/);
  });

  it('list_jobs and scan_status say when a scan ran on an older engine', async () => {
    const { tools, jobs, id } = await scanned();
    expect(textOf(await tools.list_jobs.handler({}))).not.toMatch(/older engine/);
    jobs.get(id)!.engine = '0.7.0';
    expect(textOf(await tools.list_jobs.handler({}))).toMatch(/engine 0\.7\.0 \(older\)/);
    expect(textOf(await tools.scan_status.handler({ job_id: id }))).toMatch(/older engine.*rescan_area/);
  });

  it('unknown job ids are tool errors, not crashes', async () => {
    const { tools } = setup();
    for (const name of ['scan_status', 'list_candidates', 'write_report', 'open_report', 'cancel_scan', 'resume_scan'] as const) {
      const r = await tools[name].handler({ job_id: 'nope' });
      expect(r.isError).toBe(true);
    }
  });
});

describe('small report details', () => {
  it('shows the engine version in scan_status', async () => {
    const { jobs, tools } = setup();
    const r = jobs.start(AREA, { name: 'Engine' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const { ENGINE_VERSION } = await import('../../src/scan/pipeline');
    expect(textOf(await tools.scan_status.handler({ job_id: r.data.id }))).toContain(`Engine ${ENGINE_VERSION}.`);
  });

  it('gives a small area its size with decimals, not "about 0 km2"', async () => {
    const { fmtKm2 } = await import('../../mcp/report');
    expect(fmtKm2(0.2449)).toBe('0.24');
    expect(fmtKm2(3.26)).toBe('3.3');
    expect(fmtKm2(41.6)).toBe('42');
  });

  it('keeps rank labels whole when possibilities sit by the edge of the overview', async () => {
    const { composeOverview } = await import('../../mcp/overview');
    const job = { area: { west: -83.01, south: 39.37, east: -83.0, north: 39.38 }, overviewFactor: 2 } as never;
    const ink = (lng0: number, lat0: number) => {
      const cands = [1, 2, 3].map((rank) => ({ rank, lng: lng0, lat: lat0 - rank * 0.0006 })) as never;
      const img = composeOverview(job, cands, () => null);
      let n = 0;
      for (let i = 0; i < img.rgb.length; i += 3) if (img.rgb[i] === 255 && img.rgb[i + 1] === 140 && img.rgb[i + 2] === 60) n++;
      return n;
    };
    // The same three, once in the middle and once hard against the right edge, where a label to the right would be cut off.
    const middle = ink(-83.005, 39.376), edge = ink(-83.0002, 39.376);
    expect(edge).toBeGreaterThanOrEqual(middle * 0.97);
  });
});
