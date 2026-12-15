// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { JobManager, type TileRunner } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { LiveHub } from '../../mcp/live/hub';
import { startLiveServer, type LiveServer } from '../../mcp/live/server';
import { reportRoutes } from '../../mcp/report/routes';
import { DecisionStore } from '../../mcp/decisions';
import { pickId } from '../../mcp/pickId';
import type { ReportDeps } from '../../mcp/report/tools';
import type { PickDetail, ReportData } from '../../mcp/report/data';

// Made-up ground: a small box with no known site in it.
const AREA = { west: -98.3657, south: 35.1849, east: -98.3142, north: 35.2301 };
const CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'";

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
const POINTS = { n: 2, halfM: 75, riseM: 4, dataset: 'TEST_Lidar_2018', year: 2018, xy: 'AAAAAAAAAAA=', z: 'AAAAAA==', cls: 'AAA=', int: 'AAA=' };

let open: LiveServer[] = [];
afterEach(async () => {
  await Promise.all(open.map((s) => s.close()));
  open = [];
});

async function setup(over: Partial<ReportDeps> = {}) {
  const d = mkdtempSync(join(tmpdir(), 'klidar-report-routes-'));
  const jobs = new JobManager(d, runner, { concurrency: 3, retries: 0 });
  const surveys = new SurveyManager(d, jobs);
  const panels = vi.fn(async () => ({ panels: { w: 8, h: 8, hillshade: layer(120), open: layer(90), contours: layer(200) }, win: WIN }));
  const relief = vi.fn(async () => ({ n: 2, cellM: 10, z: [0, 10, 20, 0] }));
  const points = vi.fn(async () => POINTS);
  const aerial = vi.fn(async () => JPEG as Uint8Array | null);
  const deps: ReportDeps = { views: vi.fn(async () => null), panels, relief, points, aerial, ...over };
  const decisions = new DecisionStore(jobs);
  const server = await startLiveServer({ jobs, surveys, hub: new LiveHub(jobs, surveys), page: () => '', routes: [reportRoutes({ jobs, decisions, deps })] });
  open.push(server);
  const r = jobs.start(AREA, { name: 'Demo ground' });
  if ('error' in r) throw new Error(r.error);
  const id = r.data.id;
  await jobs.idle(id);
  const cands = jobs.candidates(id);
  const base = `http://127.0.0.1:${server.port}/report/${id}`;
  const q = `?t=${server.token}`;
  return { jobs, server, id, cands, base, q, panels, relief, points, aerial, decisions };
}

const raw = (port: number, path: string, headers: Record<string, string>) =>
  new Promise<number>((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path, method: 'GET', headers }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
    r.on('error', reject);
    r.end();
  });

describe('report routes', () => {
  it('refuses a report request with no token, a wrong token or a wrong Host with 403', async () => {
    const { server, id, base, cands } = await setup();
    const wrong = server.token.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'));
    const p = pickId(id, cands[0]);
    for (const tail of ['', '/data', '/coords', `/pick/${p}`, `/pick/${p}/hillshade.png`, '/overview.png']) {
      for (const q of ['', `?t=${wrong}`, '?t=']) {
        const res = await fetch(base + tail + q);
        expect(res.status, tail + q).toBe(403);
        await res.arrayBuffer();
      }
      expect(await raw(server.port, `/report/${id}${tail}?t=${server.token}`, { host: `localhost:${server.port}` })).toBe(403);
    }
    expect(server.reportUrl(id)).toBe(`http://127.0.0.1:${server.port}/report/${id}?t=${server.token}`);
  });

  it('serves the page with the policy header', async () => {
    const { server, id } = await setup();
    const res = await fetch(server.reportUrl(id));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(res.headers.get('content-security-policy')).toBe(CSP);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const html = await res.text();
    expect(html).toContain('data-mode="served"');
    expect(html).toContain(`data-id="${id}"`);
    expect(html).toContain('Demo ground');
    expect(html).not.toContain('id="data"');
  });

  it('the data holds no latitude or longitude', async () => {
    const { base, q, id, cands, decisions } = await setup();
    expect(cands.length).toBeGreaterThan(2);
    decisions.set(id, pickId(id, cands[1]), { decision: 'keep' });
    const res = await fetch(`${base}/data${q}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.text();
    expect(body).not.toContain('"lat"');
    expect(body).not.toContain('"lng"');
    for (const c of cands) {
      expect(body).not.toContain(c.lat.toFixed(3));
      expect(body).not.toContain(Math.abs(c.lng).toFixed(3));
    }
    const data = JSON.parse(body) as ReportData;
    expect(data.kind).toBe('scan');
    expect(data.id).toBe(id);
    expect(data.details).toEqual({});
    expect(data.coordinates).toBe(false);
    expect(data.picks.map((p) => p.id)).toEqual(cands.map((c) => pickId(id, c)));
    expect(data.picks[1].decision).toBe('keep');
    expect(data.facts.possibilities).toBe(cands.length);
    expect(data.overview).toBe(`/report/${id}/overview.png${q}`);
    expect(data.overviewAerial).toBe(`/report/${id}/aerial.jpg${q}`);
    expect(data.aspect).toBeGreaterThan(0);
    expect(data.reasons.map((r) => r.key)).toContain('pond');
  });

  it('serves the clean overview and the overview aerial', async () => {
    const { base, q } = await setup();
    const ov = await fetch(`${base}/overview.png${q}`);
    expect(ov.status).toBe(200);
    expect(ov.headers.get('content-type')).toBe('image/png');
    expect(ov.headers.get('cache-control')).toBe('no-store');
    expect(ov.headers.get('x-content-type-options')).toBe('nosniff');
    expect([...new Uint8Array(await ov.arrayBuffer()).subarray(1, 4)]).toEqual([80, 78, 71]);
    const a = await fetch(`${base}/aerial.jpg${q}`);
    expect(a.status).toBe(200);
    expect(a.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await a.arrayBuffer())).toEqual(JPEG);
  });

  it('answers 404 for the overview aerial when none can be had', async () => {
    const { base, q } = await setup({ aerial: vi.fn(async () => null) });
    const a = await fetch(`${base}/aerial.jpg${q}`);
    expect(a.status).toBe(404);
    await a.arrayBuffer();
  });

  it('a pick\'s detail holds no coordinate; the coords route does', async () => {
    const { base, q, id, cands } = await setup();
    const c = cands[0], p = pickId(id, c);
    const res = await fetch(`${base}/pick/${p}${q}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const body = await res.text();
    expect(body).not.toContain('"coords"');
    expect(body).not.toContain(c.lat.toFixed(3));
    const d = JSON.parse(body) as PickDetail;
    expect(d.id).toBe(p);
    expect(d.evidence).toEqual(['Round rise', 'Sharp edge']);
    expect(d.ringFrac).toBe(0.2);
    expect(d.panels).toEqual({
      hillshade: `/report/${id}/pick/${p}/hillshade.png${q}`,
      open: `/report/${id}/pick/${p}/open.png${q}`,
      contours: `/report/${id}/pick/${p}/contours.png${q}`,
    });
    expect(d.aerial).toBe(`/report/${id}/pick/${p}/aerial.jpg${q}`);
    expect(d.relief).toEqual({ n: 2, cellM: 10, z: [0, 10, 20, 0] });
    expect(d.points).toEqual(POINTS);
    for (const k of ['hillshade', 'open', 'contours']) {
      const img = await fetch(`${base}/pick/${p}/${k}.png${q}`);
      expect(img.status, k).toBe(200);
      expect(img.headers.get('content-type')).toBe('image/png');
      await img.arrayBuffer();
    }
    const a = await fetch(`${base}/pick/${p}/aerial.jpg${q}`);
    expect(a.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await a.arrayBuffer())).toEqual(JPEG);

    const co = await fetch(`${base}/coords${q}`);
    expect(co.status).toBe(200);
    expect(co.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const all = await co.json() as Record<string, [number, number]>;
    expect(Object.keys(all)).toHaveLength(cands.length);
    for (const x of cands) expect(all[pickId(id, x)]).toEqual([x.lat, x.lng]);
  });

  it('an unknown scan, a malformed pick id, or a pick that is not in the scan gives 404', async () => {
    const { base, q, id, cands, server } = await setup();
    const p = pickId(id, cands[0]);
    const root = `http://127.0.0.1:${server.port}`;
    const paths = [
      `${root}/report/2026-01-01-0000-nothing${q}`,
      `${root}/report/2026-01-01-0000-nothing/data${q}`,
      `${root}/report/Bad_Id/data${q}`,
      `${root}/report/${'a'.repeat(121)}${q}`,
      `${root}/report/2026-01-01-0000-nothing/pick/${p}${q}`,
      `${base}/pick/ABCDEF012345${q}`,
      `${base}/pick/${p}0${q}`,
      `${base}/pick/..%2f..${q}`,
      `${base}/pick/0123456789ab${q}`,
      `${base}/pick/0123456789ab/hillshade.png${q}`,
      `${base}/pick/${p}/other.png${q}`,
      `${base}/other${q}`,
      `${root}/report${q}`,
    ];
    for (const u of paths) {
      const res = await fetch(u);
      expect(res.status, u).toBe(404);
      await res.arrayBuffer();
    }
    const post = await fetch(`${base}/data${q}`, { method: 'DELETE' });
    expect(post.status).toBe(405);
    await post.arrayBuffer();
  });

  it('a pick whose lidar cannot be read gives its detail without panels', async () => {
    const { base, q, id, cands, relief } = await setup({ panels: vi.fn(async () => null) });
    const p = pickId(id, cands[0]);
    const res = await fetch(`${base}/pick/${p}${q}`);
    expect(res.status).toBe(200);
    const d = await res.json() as PickDetail;
    expect(d.id).toBe(p);
    expect(d.evidence).toEqual(['Round rise', 'Sharp edge']);
    expect(d.panels).toBeUndefined();
    expect(d.aerial).toBeUndefined();
    expect(d.ringFrac).toBeUndefined();
    expect(relief).not.toHaveBeenCalled();
    for (const k of ['hillshade.png', 'open.png', 'contours.png']) {
      const img = await fetch(`${base}/pick/${p}/${k}${q}`);
      expect(img.status, k).toBe(404);
      await img.arrayBuffer();
    }
  });

  it('the second request for a panel does not read the lidar again', async () => {
    const { base, q, id, cands, panels, points } = await setup();
    const p = pickId(id, cands[0]);
    // Requests for the same pick at once share one read.
    const first = await Promise.all([
      fetch(`${base}/pick/${p}/hillshade.png${q}`),
      fetch(`${base}/pick/${p}/open.png${q}`),
      fetch(`${base}/pick/${p}${q}`),
    ]);
    for (const r of first) { expect(r.status).toBe(200); await r.arrayBuffer(); }
    expect(panels).toHaveBeenCalledTimes(1);
    const again = await fetch(`${base}/pick/${p}/hillshade.png${q}`);
    expect(again.status).toBe(200);
    const png = new Uint8Array(await again.arrayBuffer());
    expect([...png.subarray(1, 4)]).toEqual([80, 78, 71]);
    const d = await (await fetch(`${base}/pick/${p}${q}`)).json() as PickDetail;
    expect(d.panels?.contours).toBe(`/report/${id}/pick/${p}/contours.png${q}`);
    expect(d.relief).toEqual({ n: 2, cellM: 10, z: [0, 10, 20, 0] });
    expect(d.points).toEqual(POINTS);
    expect(panels).toHaveBeenCalledTimes(1);
    expect(points).toHaveBeenCalledTimes(1);
  });
});
