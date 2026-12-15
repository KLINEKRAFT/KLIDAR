// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { JobManager, type TileRunner } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey } from '../../mcp/surveyFile';
import { windowForView } from '../../src/elevation/window';
import { LiveHub } from '../../mcp/live/hub';
import { startLiveServer, type LiveServer } from '../../mcp/live/server';
import { reportRoutes, MAX_BODY } from '../../mcp/report/routes';
import { DecisionStore } from '../../mcp/decisions';
import { pickId } from '../../mcp/pickId';
import type { ReportDeps } from '../../mcp/report/tools';
import type { PickDetail, ReportData } from '../../mcp/report/data';

// Made-up ground: a small box with no known site in it.
const AREA = { west: -100.05, south: 30.0, east: -100.0, north: 30.05 };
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

async function setup(over: Partial<ReportDeps> = {}, opts: { retryMs?: number } = {}) {
  const d = mkdtempSync(join(tmpdir(), 'klidar-report-routes-'));
  const jobs = new JobManager(d, runner, { concurrency: 3, retries: 0 });
  const surveys = new SurveyManager(d, jobs);
  const panels = vi.fn(async () => ({ panels: { w: 8, h: 8, hillshade: layer(120), open: layer(90), contours: layer(200) }, win: WIN }));
  const surface = vi.fn(async () => ({ w: 2, h: 2, cellM: 10, riseM: 0.2, z: 'AAAKABQAAAA=' }));
  const points = vi.fn(async () => POINTS);
  const aerial = vi.fn(async () => JPEG as Uint8Array | null);
  const deps: ReportDeps = { views: vi.fn(async () => null), panels, surface, points, aerial, ...over };
  const decisions = new DecisionStore(jobs);
  const server = await startLiveServer({ jobs, surveys, hub: new LiveHub(jobs, surveys), page: () => '', routes: [reportRoutes({ jobs, surveys, decisions, deps, ...opts })] });
  open.push(server);
  const r = jobs.start(AREA, { name: 'Demo ground' });
  if ('error' in r) throw new Error(r.error);
  const id = r.data.id;
  await jobs.idle(id);
  const cands = jobs.candidates(id);
  const base = `http://127.0.0.1:${server.port}/report/${id}`;
  const q = `?t=${server.token}`;
  return { jobs, server, id, cands, base, q, panels, surface, points, aerial, decisions };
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
    expect(d.surface).toEqual({ w: 2, h: 2, cellM: 10, riseM: 0.2, z: 'AAAKABQAAAA=' });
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
    const { base, q, id, cands, surface } = await setup({ panels: vi.fn(async () => null) });
    const p = pickId(id, cands[0]);
    const res = await fetch(`${base}/pick/${p}${q}`);
    expect(res.status).toBe(200);
    const d = await res.json() as PickDetail;
    expect(d.id).toBe(p);
    expect(d.evidence).toEqual(['Round rise', 'Sharp edge']);
    expect(d.panels).toBeUndefined();
    expect(d.aerial).toBeUndefined();
    expect(d.ringFrac).toBeUndefined();
    expect(surface).not.toHaveBeenCalled();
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
    expect(d.surface).toEqual({ w: 2, h: 2, cellM: 10, riseM: 0.2, z: 'AAAKABQAAAA=' });
    expect(d.points).toEqual(POINTS);
    expect(panels).toHaveBeenCalledTimes(1);
    expect(points).toHaveBeenCalledTimes(1);
  });

  it('a pick kept by an older build, with panels but no surface, gets its surface read once and kept', async () => {
    const { base, q, id, cands, panels, surface, jobs } = await setup();
    const p = pickId(id, cands[0]);
    await (await fetch(`${base}/pick/${p}${q}`)).json();
    const file = join(jobs.folder(id), 'cache', p, 'surface.json');
    rmSync(file);
    const d = await (await fetch(`${base}/pick/${p}${q}`)).json() as PickDetail;
    expect(d.surface).toEqual({ w: 2, h: 2, cellM: 10, riseM: 0.2, z: 'AAAKABQAAAA=' });
    expect(panels).toHaveBeenCalledTimes(1);
    expect(surface).toHaveBeenCalledTimes(2);
    expect(existsSync(file)).toBe(true);
    await (await fetch(`${base}/pick/${p}${q}`)).json();
    expect(surface).toHaveBeenCalledTimes(2);
  });

  it('answers a pick as soon as its panels are in, while points and the aerial photo are still on their way', async () => {
    const never = <T>() => new Promise<T>(() => {});
    const { base, q, id, cands, panels } = await setup({ points: vi.fn(() => never<typeof POINTS | null>()), aerial: vi.fn(() => never<Uint8Array | null>()) });
    const p = pickId(id, cands[0]);
    const t0 = Date.now();
    const res = await fetch(`${base}/pick/${p}${q}`);
    expect(Date.now() - t0).toBeLessThan(1000);
    const d = await res.json() as PickDetail;
    expect(d.panels?.hillshade).toBe(`/report/${id}/pick/${p}/hillshade.png${q}`);
    expect(d.surface).toEqual({ w: 2, h: 2, cellM: 10, riseM: 0.2, z: 'AAAKABQAAAA=' });
    expect(d.points).toBeUndefined();
    expect(d.aerial).toBeUndefined();
    expect(d.pending).toEqual(['points', 'aerial']);
    // Asked again while they are still out: quick again, still pending, the lidar not read again.
    const t1 = Date.now();
    const again = await (await fetch(`${base}/pick/${p}${q}`)).json() as PickDetail;
    expect(Date.now() - t1).toBeLessThan(1000);
    expect(again.pending).toEqual(['points', 'aerial']);
    expect(panels).toHaveBeenCalledTimes(1);
  });

  it('a pick\'s points and photo come in later, and a request that came to nothing is not tried again within the window', async () => {
    let answer: (v: typeof POINTS | null) => void = () => {};
    const points = vi.fn(() => new Promise<typeof POINTS | null>((r) => { answer = r; }));
    const aerial = vi.fn(async () => null);
    const { base, q, id, cands } = await setup({ points, aerial, aerialBudgetMs: 50 });
    const p = pickId(id, cands[0]), p2 = pickId(id, cands[1]);
    const first = await (await fetch(`${base}/pick/${p}${q}`)).json() as PickDetail;
    expect(first.pending).toEqual(['points']);
    expect(first.aerial).toBeUndefined();
    answer(POINTS);
    await new Promise((r) => setTimeout(r, 20));
    const later = await (await fetch(`${base}/pick/${p}${q}`)).json() as PickDetail;
    expect(later.points).toEqual(POINTS);
    expect(later.pending).toBeUndefined();
    // The photo came to nothing: neither the detail nor its route asks again.
    for (let i = 0; i < 3; i++) {
      const d = await (await fetch(`${base}/pick/${p}${q}`)).json() as PickDetail;
      expect(d.aerial).toBeUndefined();
      expect(d.pending).toBeUndefined();
      const a = await fetch(`${base}/pick/${p}/aerial.jpg${q}`);
      expect(a.status).toBe(404);
      await a.arrayBuffer();
    }
    expect(points).toHaveBeenCalledTimes(1);
    expect(aerial.mock.calls.filter((c) => (c as unknown[])[1] === p)).toHaveLength(1);
    // Points that came to nothing are remembered the same way.
    const d2 = await (await fetch(`${base}/pick/${p2}${q}`)).json() as PickDetail;
    expect(d2.pending).toEqual(['points']);
    answer(null);
    await new Promise((r) => setTimeout(r, 20));
    for (let i = 0; i < 2; i++) {
      const d = await (await fetch(`${base}/pick/${p2}${q}`)).json() as PickDetail;
      expect(d.points).toBeUndefined();
      expect(d.pending).toBeUndefined();
    }
    expect(points).toHaveBeenCalledTimes(2);
  });

  it('tries a failed request again once the window has passed', async () => {
    const aerial = vi.fn(async () => null as Uint8Array | null);
    const { base, q } = await setup({ aerial }, { retryMs: 30 });
    expect((await fetch(`${base}/aerial.jpg${q}`)).status).toBe(404);
    expect((await fetch(`${base}/aerial.jpg${q}`)).status).toBe(404);
    expect(aerial).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 50));
    aerial.mockResolvedValue(JPEG);
    expect((await fetch(`${base}/aerial.jpg${q}`)).status).toBe(200);
    expect(aerial).toHaveBeenCalledTimes(2);
  });
});

/** A POST to the decide route as the page sends it: from the server's own Origin unless told otherwise. */
const decide = (base: string, q: string, port: number, body: unknown, origin = `http://127.0.0.1:${port}`) =>
  fetch(`${base}/decide${q}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

/** A POST with a body of any size, sent in pieces with no length given up front; resolves to the status. */
const streamed = (port: number, path: string, bytes: number) =>
  new Promise<number>((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path, method: 'POST', headers: { origin: `http://127.0.0.1:${port}`, 'transfer-encoding': 'chunked' } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
    r.on('error', reject);
    const piece = Buffer.alloc(1024, 32);
    let sent = 0;
    const more = () => {
      while (sent < bytes) {
        sent += piece.length;
        if (!r.write(piece)) { r.once('drain', more); return; }
      }
      r.end();
    };
    more();
  });

describe('report routes: decisions', () => {
  it('a decision is saved and comes back in the data', async () => {
    const { base, q, id, cands, server, decisions } = await setup();
    const p = pickId(id, cands[1]);
    const res = await decide(base, q, server.port, { pick: p, decision: 'reject', reason: 'pond', note: 'Spoil by the dam' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await res.json()).toEqual({ ok: true, counts: { reviewed: 1, keep: 0, unsure: 0, reject: 1 } });
    expect(decisions.all(id)[p]).toMatchObject({ decision: 'reject', reason: 'pond', note: 'Spoil by the dam' });
    const data = await (await fetch(`${base}/data${q}`)).json() as ReportData;
    expect(data.picks[1]).toMatchObject({ id: p, decision: 'reject', reason: 'pond' });
    expect(data.counts).toEqual({ reviewed: 1, keep: 0, unsure: 0, reject: 1 });
    const d = await (await fetch(`${base}/pick/${p}${q}`)).json() as PickDetail;
    expect(d.note).toBe('Spoil by the dam');
  });

  it('null clears it', async () => {
    const { base, q, id, cands, server, decisions } = await setup();
    const p = pickId(id, cands[0]);
    expect((await decide(base, q, server.port, { pick: p, decision: 'keep' })).status).toBe(200);
    const res = await decide(base, q, server.port, { pick: p, decision: null });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, counts: { reviewed: 0, keep: 0, unsure: 0, reject: 0 } });
    expect(decisions.all(id)[p]).toBeUndefined();
    const data = await (await fetch(`${base}/data${q}`)).json() as ReportData;
    expect(data.picks[0].decision).toBeUndefined();
    expect(data.counts).toEqual({ reviewed: 0, keep: 0, unsure: 0, reject: 0 });
  });

  it('a POST from another Origin gets 403', async () => {
    const { base, q, id, cands, server, decisions } = await setup();
    const p = pickId(id, cands[0]);
    for (const origin of ['http://localhost:' + server.port, 'http://127.0.0.1:1', 'null']) {
      const res = await decide(base, q, server.port, { pick: p, decision: 'keep' }, origin);
      expect(res.status, origin).toBe(403);
      await res.arrayBuffer();
    }
    // No Origin at all is refused the same way.
    const none = await new Promise<number>((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port: server.port, path: `/report/${id}/decide${q}`, method: 'POST' }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      r.on('error', reject);
      r.end(JSON.stringify({ pick: p, decision: 'keep' }));
    });
    expect(none).toBe(403);
    expect(decisions.all(id)).toEqual({});
    // The token is still checked first.
    const res = await fetch(`${base}/decide?t=wrong`, { method: 'POST', headers: { origin: `http://127.0.0.1:${server.port}` }, body: '{}' });
    expect(res.status).toBe(403);
    await res.arrayBuffer();
  });

  it('an unknown pick gets 404', async () => {
    const { base, q, server, id, decisions } = await setup();
    for (const pick of ['0123456789ab', 'ABCDEF012345', '../../etc', '0123456789abc', '']) {
      const res = await decide(base, q, server.port, { pick, decision: 'keep' });
      expect(res.status, pick).toBe(404);
      await res.arrayBuffer();
    }
    const root = `http://127.0.0.1:${server.port}`;
    const gone = await decide(`${root}/report/2026-01-01-0000-nothing`, q, server.port, { pick: '0123456789ab', decision: 'keep' });
    expect(gone.status).toBe(404);
    await gone.arrayBuffer();
    expect(decisions.all(id)).toEqual({});
  });

  it('a body over 4096 bytes gets 413', async () => {
    expect(MAX_BODY).toBe(4096);
    const { base, q, id, cands, server, decisions } = await setup();
    const p = pickId(id, cands[0]);
    const big = JSON.stringify({ pick: p, decision: 'keep', note: 'x'.repeat(MAX_BODY) });
    const res = await decide(base, q, server.port, big);
    expect(res.status).toBe(413);
    await res.arrayBuffer();
    // Sent in pieces with no length up front: answered once the limit is passed, not after the whole body.
    expect(await streamed(server.port, `/report/${id}/decide${q}`, 4 * 1024 * 1024)).toBe(413);
    expect(decisions.all(id)).toEqual({});
    // Just under the limit is fine.
    const fits = JSON.stringify({ pick: p, decision: 'keep', note: '' });
    const ok = await decide(base, q, server.port, fits.slice(0, -2) + 'x'.repeat(MAX_BODY - fits.length) + '"}');
    expect(ok.status).toBe(200);
    await ok.arrayBuffer();
  });

  it('bad JSON gets 400', async () => {
    const { base, q, id, server, decisions } = await setup();
    for (const body of ['{', 'keep', '', '[]', 'null', '"keep"']) {
      const res = await decide(base, q, server.port, body);
      expect(res.status, body).toBe(400);
      await res.arrayBuffer();
    }
    expect(decisions.all(id)).toEqual({});
  });

  it('a decision other than the three gets 400', async () => {
    const { base, q, id, cands, server, decisions } = await setup();
    const p = pickId(id, cands[0]);
    const bad: unknown[] = [
      { pick: p, decision: 'maybe' }, { pick: p, decision: 'KEEP' }, { pick: p }, { pick: p, decision: 1 },
      { pick: p, decision: 'reject', reason: 3 }, { pick: p, decision: 'keep', note: ['a'] }, { pick: 12, decision: 'keep' },
    ];
    for (const b of bad) {
      const res = await decide(base, q, server.port, b);
      expect(res.status, JSON.stringify(b)).toBe(400);
      await res.arrayBuffer();
    }
    expect(decisions.all(id)).toEqual({});
  });

  it('two posts on one pick: the last wins and its answer carries the new counts', async () => {
    const { base, q, id, cands, server, decisions } = await setup();
    const a = pickId(id, cands[0]), b = pickId(id, cands[1]);
    expect((await decide(base, q, server.port, { pick: b, decision: 'unsure' })).status).toBe(200);
    // Two tabs: one keeps the pick, the other then rejects it.
    const first = await (await decide(base, q, server.port, { pick: a, decision: 'keep' })).json();
    expect(first).toEqual({ ok: true, counts: { reviewed: 2, keep: 1, unsure: 1, reject: 0 } });
    const second = await (await decide(base, q, server.port, { pick: a, decision: 'reject', reason: 'road' })).json();
    expect(second).toEqual({ ok: true, counts: { reviewed: 2, keep: 0, unsure: 1, reject: 1 } });
    expect(decisions.all(id)[a]).toMatchObject({ decision: 'reject', reason: 'road' });
  });

  it('decide takes only POST, and the other routes only GET', async () => {
    const { base, q } = await setup();
    const get = await fetch(`${base}/decide${q}`);
    expect(get.status).toBe(405);
    expect(get.headers.get('allow')).toBe('POST');
    await get.arrayBuffer();
    const post = await fetch(`${base}/data${q}`, { method: 'POST', body: '{}' });
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET');
    await post.arrayBuffer();
  });
});

describe('report routes: the showcase', () => {
  const build = (base: string, q: string, port: number, origin = `http://127.0.0.1:${port}`) =>
    fetch(`${base}/showcase${q}`, { method: 'POST', headers: { origin } });

  it('the showcase route writes the kept picks and opens them', async () => {
    const open = vi.fn(async () => {});
    const { base, q, id, cands, server, decisions, jobs } = await setup({ open });
    decisions.set(id, pickId(id, cands[0]), { decision: 'keep' });
    decisions.set(id, pickId(id, cands[2]), { decision: 'keep' });
    const res = await build(base, q, server.port);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await res.json()).toEqual({ ok: true, chapters: 2, reviewed: true });
    const file = join(jobs.folder(id), 'showcase.html');
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8').match(/<section class="chapter /g)).toHaveLength(2);
    // Built with coordinates off: the file holds none.
    for (const c of cands) expect(readFileSync(file, 'utf8')).not.toContain(c.lat.toFixed(3));
    expect(open).toHaveBeenCalledWith(file);
    // Nothing kept: the top five, not reviewed.
    decisions.set(id, pickId(id, cands[0]), null);
    decisions.set(id, pickId(id, cands[2]), null);
    expect(await (await build(base, q, server.port)).json()).toEqual({ ok: true, chapters: Math.min(5, cands.length), reviewed: false });
  });

  it('two presses at the same time share one build and open the file once', async () => {
    const open = vi.fn(async () => {});
    // A slow build, so the second press arrives while the first is still building.
    const panels = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 150));
      return { panels: { w: 8, h: 8, hillshade: layer(120), open: layer(90), contours: layer(200) }, win: WIN };
    });
    const { base, q, id, cands, server, decisions, jobs } = await setup({ open, panels });
    decisions.set(id, pickId(id, cands[0]), { decision: 'keep' });
    const [a, b] = await Promise.all([build(base, q, server.port), build(base, q, server.port)]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(await a.json()).toEqual({ ok: true, chapters: 1, reviewed: true });
    expect(await b.json()).toEqual({ ok: true, chapters: 1, reviewed: true });
    expect(panels).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(join(jobs.folder(id), 'showcase.html'));
    // A later press builds and opens again.
    expect((await build(base, q, server.port)).status).toBe(200);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('the showcase route refuses another Origin', async () => {
    const open = vi.fn(async () => {});
    const { base, q, id, server, jobs } = await setup({ open });
    for (const origin of ['http://localhost:' + server.port, 'http://127.0.0.1:1', 'null']) {
      const res = await build(base, q, server.port, origin);
      expect(res.status, origin).toBe(403);
      await res.arrayBuffer();
    }
    const none = await new Promise<number>((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port: server.port, path: `/report/${id}/showcase${q}`, method: 'POST' }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      r.on('error', reject);
      r.end();
    });
    expect(none).toBe(403);
    const wrong = await fetch(`${base}/showcase?t=wrong`, { method: 'POST', headers: { origin: `http://127.0.0.1:${server.port}` } });
    expect(wrong.status).toBe(403);
    await wrong.arrayBuffer();
    expect(existsSync(join(jobs.folder(id), 'showcase.html'))).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('the showcase route takes only POST with an empty body, and an unknown scan gets 404', async () => {
    const { base, q, id, server, jobs } = await setup({ open: vi.fn(async () => {}) });
    const get = await fetch(`${base}/showcase${q}`);
    expect(get.status).toBe(405);
    expect(get.headers.get('allow')).toBe('POST');
    await get.arrayBuffer();
    const body = await fetch(`${base}/showcase${q}`, { method: 'POST', headers: { origin: `http://127.0.0.1:${server.port}` }, body: '{"picks":{"min_score":0}}' });
    expect(body.status).toBe(400);
    await body.arrayBuffer();
    const gone = await build(`http://127.0.0.1:${server.port}/report/2026-01-01-0000-nothing`, q, server.port);
    expect(gone.status).toBe(404);
    await gone.arrayBuffer();
    expect(existsSync(join(jobs.folder(id), 'showcase.html'))).toBe(false);
  });
});

describe('report routes: a survey', () => {
  // Made-up ground: two 300 m circles and one lone box, nowhere in particular.
  const nearCorner: TileRunner = async (t) => {
    const lat = t.core[3] - 300 / 111000, lng = t.core[0] + 300 / (111000 * Math.cos((t.core[3] * Math.PI) / 180));
    return {
      candidates: [
        { lat, lng, outline: [[lng, lat]], score: 70, height_m: 1.2, diameter_m: 18, evidence: ['Round rise'], alt: 'Unknown' },
        { lat: lat - 0.0005, lng, outline: [[lng, lat]], score: 50, height_m: 0.8, diameter_m: 12, evidence: ['Low rise'], alt: 'Unknown' },
      ],
      sources: ['TEST_Lidar_2018'],
      overview: (() => {
        const win = windowForView(t.bbox);
        const w = Math.ceil(win.w / 25), h = Math.ceil(win.h / 25);
        return { gray: new Uint8Array(w * h).fill(150), w, h, factor: 25, win };
      })(),
    };
  };

  async function surveySetup() {
    const d = mkdtempSync(join(tmpdir(), 'klidar-report-survey-'));
    const jobs = new JobManager(d, nearCorner, { concurrency: 2, retries: 0 });
    const surveys = new SurveyManager(d, jobs, { areasAtOnce: 2 });
    const deps: ReportDeps = {
      views: vi.fn(async () => null),
      panels: vi.fn(async () => ({ panels: { w: 8, h: 8, hillshade: layer(120), open: layer(90), contours: layer(200) }, win: WIN })),
      aerial: vi.fn(async () => JPEG as Uint8Array | null),
    };
    const decisions = new DecisionStore(jobs);
    const server = await startLiveServer({ jobs, surveys, hub: new LiveHub(jobs, surveys), page: () => '', routes: [reportRoutes({ jobs, surveys, decisions, deps })] });
    open.push(server);
    const parsed = parseSurvey(JSON.stringify({ name: 'Test survey', areas: [{ name: 'Spot 1', lat: 30.0, lng: -100.0, radius_m: 300 }, { name: 'Spot 2', lat: 30.1, lng: -100.0, radius_m: 300 }] }));
    if ('error' in parsed) throw new Error(parsed.error);
    const s = surveys.start(parsed.data);
    await surveys.idle(s.id);
    const lone = jobs.start({ west: -100.05, south: 31.0, east: -100.0, north: 31.05 }, { name: 'Lone ground' });
    if ('error' in lone) throw new Error(lone.error);
    await jobs.idle(lone.data.id);
    const all = surveys.candidates(s.id);
    const q = `?t=${server.token}`;
    const root = `http://127.0.0.1:${server.port}/report`;
    return { d, jobs, surveys, decisions, server, s: surveys.get(s.id)!, all, lone: lone.data.id, q, root, base: `${root}/${s.id}` };
  }

  it('the survey data has every area\'s picks and no latitude or longitude', async () => {
    const { base, q, all, s } = await surveySetup();
    expect(all.length).toBe(4);
    const res = await fetch(`${base}/data${q}`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).not.toContain('"lat"');
    expect(body).not.toContain('"lng"');
    const data = JSON.parse(body) as ReportData;
    expect(data.kind).toBe('survey');
    expect(data.id).toBe(s.id);
    expect(data.picks.map((p) => p.rank)).toEqual([1, 2, 3, 4]);
    expect(new Set(data.picks.map((p) => p.area))).toEqual(new Set([0, 1]));
    expect((data.facts as { areas: unknown[] }).areas).toHaveLength(2);
    expect(data.overview).toBe(`/report/${s.id}/overview.png${q}`);
    expect(data.overviewAerial).toBeUndefined();
    const page = await fetch(`${base}${q}`);
    const html = await page.text();
    expect(html).toContain('Test survey');
    // Labelled for a survey from the start, not only once the data has come.
    expect(html).toContain('<span id="big-cap" class="cap">TILES SCANNED</span>');
  });

  it('an area scan named like its survey keeps its own report', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-report-same-name-'));
    const jobs = new JobManager(d, nearCorner, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const deps: ReportDeps = { views: vi.fn(async () => null), aerial: vi.fn(async () => null) };
    const server = await startLiveServer({ jobs, surveys, hub: new LiveHub(jobs, surveys), page: () => '', routes: [reportRoutes({ jobs, surveys, decisions: new DecisionStore(jobs), deps })] });
    open.push(server);
    const parsed = parseSurvey(JSON.stringify({ name: 'Bend', areas: [{ name: 'Bend', lat: 30.0, lng: -100.0, radius_m: 300 }] }));
    if ('error' in parsed) throw new Error(parsed.error);
    const s = surveys.start(parsed.data);
    await surveys.idle(s.id);
    const area = surveys.get(s.id)!.areas[0].jobId!;
    expect(area).not.toBe(s.id);
    const q = `?t=${server.token}`;
    const scan = await (await fetch(`http://127.0.0.1:${server.port}/report/${area}/data${q}`)).json() as ReportData;
    expect(scan.kind).toBe('scan');
    expect(scan.id).toBe(area);
    const whole = await (await fetch(`http://127.0.0.1:${server.port}/report/${s.id}/data${q}`)).json() as ReportData;
    expect(whole.kind).toBe('survey');
  });

  it('the survey map is drawn once and kept until more tiles are read', async () => {
    const { base, q, jobs, surveys, s } = await surveySetup();
    const read = vi.spyOn(jobs, 'overview');
    const a = await fetch(`${base}/overview.png${q}`);
    expect(a.status).toBe(200);
    expect(a.headers.get('content-type')).toBe('image/png');
    const first = new Uint8Array(await a.arrayBuffer());
    const calls = read.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) {
      const b = await fetch(`${base}/overview.png${q}`);
      expect(new Uint8Array(await b.arrayBuffer())).toEqual(first);
    }
    expect((await fetch(`${base}/data${q}`)).status).toBe(200);
    expect(read.mock.calls.length).toBe(calls);
    expect(existsSync(join(surveys.folder(s.id), 'cache', 'overview.png'))).toBe(true);
    const photo = await fetch(`${base}/aerial.jpg${q}`);
    expect(photo.status).toBe(404);
    await photo.arrayBuffer();
  });

  it('a decision on a survey pick is saved in its own scan\'s folder', async () => {
    const { base, q, server, all, jobs, decisions, surveys, s } = await surveySetup();
    const c = all.find((x) => x.area === 'Spot 2')!;
    const p = pickId(c.jobId, c);
    const res = await decide(base, q, server.port, { pick: p, decision: 'keep' });
    expect(res.status).toBe(200);
    const answer = await res.json() as { ok: boolean; counts: { reviewed: number; keep: number } };
    expect(answer.counts).toMatchObject({ reviewed: 1, keep: 1 });
    expect(decisions.all(c.jobId)[p]?.decision).toBe('keep');
    expect(existsSync(join(jobs.folder(c.jobId), 'decisions.json'))).toBe(true);
    const other = all.find((x) => x.area === 'Spot 1')!;
    expect(decisions.all(other.jobId)).toEqual({});
    expect(existsSync(join(surveys.folder(s.id), 'decisions.json'))).toBe(false);
    // The pick's detail and pictures come through the survey's own address.
    const detail = await fetch(`${base}/pick/${p}${q}`);
    expect(detail.status).toBe(200);
    const dj = await detail.json() as PickDetail;
    expect(dj.panels?.hillshade).toBe(`/report/${s.id}/pick/${p}/hillshade.png${q}`);
    const png = await fetch(`${base}/pick/${p}/hillshade.png${q}`);
    expect(png.status).toBe(200);
    await png.arrayBuffer();
  });

  it('the same decision shows when that scan\'s own report is opened', async () => {
    const { base, q, root, server, all } = await surveySetup();
    const c = all[1];
    const p = pickId(c.jobId, c);
    expect((await decide(base, q, server.port, { pick: p, decision: 'reject', reason: 'pond' })).status).toBe(200);
    const own = await (await fetch(`${root}/${c.jobId}/data${q}`)).json() as ReportData;
    const mine = own.picks.find((x) => x.id === p)!;
    expect(mine.decision).toBe('reject');
    expect(mine.reason).toBe('pond');
    const again = await (await fetch(`${base}/data${q}`)).json() as ReportData;
    expect(again.picks.find((x) => x.id === p)?.decision).toBe('reject');
    expect(again.counts).toMatchObject({ reviewed: 1, reject: 1 });
  });

  it('a survey\'s pick that is not in it gives 404', async () => {
    const { base, q, server, jobs, lone, decisions } = await surveySetup();
    const stranger = pickId(lone, jobs.candidates(lone)[0]);
    for (const tail of [`/pick/${stranger}`, `/pick/${stranger}/hillshade.png`, `/pick/${stranger}/aerial.jpg`, '/pick/0123456789ab']) {
      const res = await fetch(`${base}${tail}${q}`);
      expect(res.status, tail).toBe(404);
      await res.arrayBuffer();
    }
    const res = await decide(base, q, server.port, { pick: stranger, decision: 'keep' });
    expect(res.status).toBe(404);
    await res.arrayBuffer();
    expect(decisions.all(lone)).toEqual({});
  });

  it('the coordinates route gives every area\'s picks', async () => {
    const { base, q, all } = await surveySetup();
    const m = await (await fetch(`${base}/coords${q}`)).json() as Record<string, [number, number]>;
    expect(Object.keys(m).sort()).toEqual(all.map((c) => pickId(c.jobId, c)).sort());
  });
});
