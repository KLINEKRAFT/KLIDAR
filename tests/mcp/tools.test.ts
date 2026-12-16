// @vitest-environment node
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner } from '../../mcp/jobs';
import { createTools, CHAT_IMAGE_BUDGET } from '../../mcp/tools';
import { raster } from '../../mcp/png';
import { DecisionStore } from '../../mcp/decisions';
import { pickId } from '../../mcp/pickId';

// Made-up ground: a small box with no known site in it.
const AREA = { west: -100.05, south: 30.0, east: -100.0, north: 30.045 };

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
  const surface = vi.fn(async () => ({ w: 4, h: 4, cellM: 10, riseM: 0.7, z: 'AAAAAAAAAAAAADIAPAAAAAAANwBGAAAAAAAAAAAAAAA=' }));
  const open = vi.fn(async () => {});
  const points = vi.fn(async () => ({ n: 2, halfM: 75, riseM: 4, dataset: 'FL_Test_2018', year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' }));
  const decisions = new DecisionStore(jobs);
  return { d, jobs, views, surface, open, points, decisions, tools: createTools(jobs, { views, surface, open, points, decisions }) };
};
const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');

async function scanned() {
  const s = setup();
  const r = await s.tools.scan_area.handler({ ...AREA, name: 'Demo ground' });
  const id = /job ([^\s:]+)/.exec(textOf(r))![1];
  await s.jobs.idle(id);
  return { ...s, id };
}

describe('MCP tools', () => {
  it('every tool is described, and none writes to Supabase', () => {
    const { tools } = setup();
    expect(Object.keys(tools).sort()).toEqual(['cancel_scan', 'candidate_views', 'list_candidates', 'list_jobs', 'rescan_area', 'resume_scan', 'scan_area', 'scan_status']);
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
    const tools = createTools(jobs, { views: vi.fn(), surface: vi.fn(), open: vi.fn(), points: vi.fn() } as never);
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

  it('list_candidates with decision keep lists only kept picks', async () => {
    const { tools, id, jobs, decisions } = await scanned();
    const c = jobs.candidates(id);
    decisions.set(id, pickId(id, c[0]), { decision: 'keep' });
    decisions.set(id, pickId(id, c[1]), { decision: 'reject', reason: 'pond' });
    decisions.set(id, pickId(id, c[2]), { decision: 'reject', reason: 'Cattle pen' });
    decisions.set(id, pickId(id, c[3]), { decision: 'unsure' });
    const kept = textOf(await tools.list_candidates.handler({ job_id: id, decision: 'keep' }));
    expect(kept.match(/^#\d+/gm)).toEqual(['#1']);
    expect(kept).toMatch(/^#1 .*decision: kept$/m);
    const out = textOf(await tools.list_candidates.handler({ job_id: id, decision: 'reject' }));
    expect(out).toMatch(/^#2 .*decision: rejected \(pond dam or spoil\)$/m);
    expect(out).toMatch(/^#3 .*decision: rejected \(Cattle pen\)$/m);
    expect(out.match(/^#\d+/gm)).toHaveLength(2);
    expect(textOf(await tools.list_candidates.handler({ job_id: id, decision: 'unsure' }))).toMatch(/^#4 .*decision: not sure$/m);
    const none = textOf(await tools.list_candidates.handler({ job_id: id, decision: 'none' }));
    expect(none.match(/^#\d+/gm)).toHaveLength(c.length - 4);
    expect(none).not.toMatch(/decision:/);
    // Without a filter every pick is listed, each decided one with its decision.
    const all = textOf(await tools.list_candidates.handler({ job_id: id }));
    expect(all.match(/^#\d+/gm)).toHaveLength(c.length);
    expect(all.match(/decision: /g)).toHaveLength(4);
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
    for (const name of ['scan_status', 'list_candidates', 'cancel_scan', 'resume_scan'] as const) {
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
    const job = { area: { west: -100.01, south: 30.0, east: -100.0, north: 30.01 }, overviewFactor: 2 } as never;
    const ink = (lng0: number, lat0: number) => {
      const cands = [1, 2, 3].map((rank) => ({ rank, lng: lng0, lat: lat0 - rank * 0.0006 })) as never;
      const img = composeOverview(job, cands, () => null);
      let n = 0;
      for (let i = 0; i < img.rgb.length; i += 3) if (img.rgb[i] === 255 && img.rgb[i + 1] === 140 && img.rgb[i + 2] === 60) n++;
      return n;
    };
    // The same three, once in the middle and once hard against the right edge, where a label to the right would be cut off.
    const middle = ink(-100.005, 30.006), edge = ink(-100.0002, 30.006);
    expect(middle).toBeGreaterThan(0);
    expect(edge).toBeGreaterThanOrEqual(middle * 0.97);
  });
});

describe('candidate lines by kind', () => {
  const base = { rank: 3, tile: 0, lat: 30.1, lng: -100.1, score: 60, outline: [] as [number, number][], height_m: 0.6, diameter_m: 40, evidence: [] };
  it('a ring says what it is and its size, with no look-alike', async () => {
    const { candidateLine } = await import('../../mcp/report');
    const { surveyLine } = await import('../../mcp/surveyTools');
    const { RING_ALT } = await import('../../src/scan/kinds');
    const ring = { ...base, alt: RING_ALT };
    for (const l of [candidateLine(ring), surveyLine({ ...ring, area: 'A', jobId: 'j', overall: 1 })]) {
      expect(l).toContain('Possible ring or enclosure, 40 m across \u00b7 ditch 0.6 m');
      expect(l).not.toContain('look-alike: Possible ring');
    }
  });
  it('a mound names its look-alike, or none', async () => {
    const { candidateLine } = await import('../../mcp/report');
    const { surveyLine } = await import('../../mcp/surveyTools');
    expect(candidateLine({ ...base, alt: 'Pond dam' })).toContain('look-alike: Pond dam');
    expect(candidateLine({ ...base, alt: 'Unknown' })).toContain('look-alike: none');
    expect(surveyLine({ ...base, alt: 'Unknown', area: 'A', jobId: 'j', overall: 1 })).toContain('look-alike: none');
  });
  it('a platform gives its title and keeps its look-alike line', async () => {
    const { candidateLine } = await import('../../mcp/report');
    const l = candidateLine({ ...base, alt: 'Unknown', kind: 'platform', height_m: 1.8, diameter_m: 50 });
    expect(l).toContain('Possible platform mound, 50 m across \u00b7 rise 1.8 m');
    expect(l).toContain('look-alike: none');
  });
});
