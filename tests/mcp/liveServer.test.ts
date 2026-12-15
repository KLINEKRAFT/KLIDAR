// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { JobManager, type TileRunner, type TileOutcome } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey } from '../../mcp/surveyFile';
import { LiveHub } from '../../mcp/live/hub';
import { startLiveServer, type LiveServer, type PageRoute } from '../../mcp/live/server';
import { unzlibSync } from 'fflate';
import { tilePng, TILE_PX } from '../../mcp/live/tileImage';
import { inCore, type HuntTile } from '../../src/hunt/tiles';
import { windowForView } from '../../src/elevation/window';
import { fromUtm } from '../../src/geo/utm';
import type { TileOverview } from '../../mcp/jobs';

const centre = (t: HuntTile): [number, number] => [(t.core[0] + t.core[2]) / 2, (t.core[1] + t.core[3]) / 2];

/** A tile's overview as the runner saves it: its scan window (core plus the overlap), with each cell's grey from paint(lng, lat). */
const overviewOf = (t: HuntTile, factor: number, paint: (lng: number, lat: number) => number): TileOverview => {
  const win = windowForView(t.bbox);
  const w = Math.ceil(win.w / factor), h = Math.ceil(win.h / factor);
  const gray = new Uint8Array(w * h);
  // Through the window's corners: UTM is close to linear across a tile, and proj4 for every cell is slow.
  const nw = fromUtm(win.x0, win.y0, win.zone), ne = fromUtm(win.x0 + w * factor, win.y0, win.zone);
  const sw = fromUtm(win.x0, win.y0 - h * factor, win.zone), se = fromUtm(win.x0 + w * factor, win.y0 - h * factor, win.zone);
  for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
    const u = (col + 0.5) / w, v = (row + 0.5) / h;
    const lng = (1 - u) * (1 - v) * nw[0] + u * (1 - v) * ne[0] + (1 - u) * v * sw[0] + u * v * se[0];
    const lat = (1 - u) * (1 - v) * nw[1] + u * (1 - v) * ne[1] + (1 - u) * v * sw[1] + u * v * se[1];
    gray[row * w + col] = paint(lng, lat);
  }
  return { gray, w, h, factor, win };
};
const overview = (t: HuntTile) => overviewOf(t, 50, () => 120);

/** Tile 0 has lidar and an overview; every other tile has none. */
const quick: TileRunner = async (t): Promise<TileOutcome> => {
  const [lng, lat] = centre(t);
  return {
    candidates: [{ lat, lng, outline: [[lng, lat]], score: 70, height_m: 1.2, diameter_m: 18, evidence: [], alt: 'Unknown' }],
    sources: ['S'],
    ...(t.idx === 0 ? { overview: overview(t) } : {}),
  };
};

/** A runner that waits until released; rearm() makes later tiles wait again. */
const held = () => {
  let release!: () => void;
  let gate!: Promise<void>;
  const rearm = () => { gate = new Promise<void>((r) => { release = r; }); };
  rearm();
  const run: TileRunner = async (t, o) => { await gate; return quick(t, o); };
  return { run, release: () => release(), rearm };
};

const page = (o: { id: string; token: string; name: string }) => `<!doctype html><title>${o.name}</title><p>${o.id}</p>`;
const TWO = { west: -95, south: 35, east: -94.98, north: 35.001 };
const circle = (name: string, lat: number) => ({ name, lat, lng: -94.6, radius_m: 300 });
const parse = (areas: unknown[]) => {
  const r = parseSurvey(JSON.stringify({ name: 'S', areas }));
  if ('error' in r) throw new Error(r.error);
  return r.data;
};
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

let open: LiveServer[] = [];
const setup = async (runner: TileRunner, routes?: PageRoute[]) => {
  const d = mkdtempSync(join(tmpdir(), 'klidar-live-server-'));
  const jobs = new JobManager(d, runner, { concurrency: 1, retries: 0 });
  const surveys = new SurveyManager(d, jobs, { areasAtOnce: 1 });
  const hub = new LiveHub(jobs, surveys);
  const server = await startLiveServer({ jobs, surveys, hub, page, ...(routes ? { routes } : {}) });
  open.push(server);
  const base = `http://127.0.0.1:${server.port}`;
  const q = `?t=${server.token}`;
  return { jobs, surveys, hub, server, base, q };
};

afterEach(async () => {
  await Promise.all(open.map((s) => s.close()));
  open = [];
});

/** A raw request, so the Host and Origin headers can be anything. */
const raw = (port: number, path: string, headers: Record<string, string>, method = 'GET') =>
  new Promise<{ status: number; headers: Record<string, unknown> }>((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      res.resume();
      resolve({ status: res.statusCode ?? 0, headers: res.headers });
    });
    r.on('error', reject);
    r.end();
  });

const origin = (s: LiveServer) => ({ origin: `http://127.0.0.1:${s.port}` });

describe('live server', () => {
  it('live routes still work with report routes installed', async () => {
    const seen: string[] = [];
    // One route that answers its own path and leaves everything else to the next.
    const mine: PageRoute = (c) => {
      seen.push(c.path);
      if (c.path !== '/report/x') return false;
      c.json(c.res, 200, { token: c.token === c.params.get('t'), sameOrigin: c.sameOrigin, method: c.method });
      return true;
    };
    const later: PageRoute = async () => false;
    const { base, q, jobs, server } = await setup(quick, [mine, later]);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const page = await fetch(`${base}/live/${r.data.id}${q}`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain(r.data.id);
    const tile = await fetch(`${base}/live/${r.data.id}/tile/0/0.png${q}`);
    expect(tile.status).toBe(200);
    expect(tile.headers.get('content-type')).toBe('image/png');
    await tile.arrayBuffer();
    const own = await fetch(`${base}/report/x${q}`, { headers: origin(server) });
    expect(own.status).toBe(200);
    expect(await own.json()).toEqual({ token: true, sameOrigin: true, method: 'GET' });
    // Routes see nothing before the Host and token checks pass.
    const before = seen.length;
    expect((await fetch(`${base}/report/x`)).status).toBe(403);
    expect((await raw(server.port, `/report/x${q}`, { host: 'evil.test' })).status).toBe(403);
    expect(seen.length).toBe(before);
    expect((await fetch(`${base}/report/y${q}`)).status).toBe(404);
  });


  it('is bound to 127.0.0.1', async () => {
    const { server } = await setup(quick);
    expect(server.address).toBe('127.0.0.1');
    expect(server.port).toBeGreaterThan(0);
  });

  it('makes a 32-byte hex token and a page url with it', async () => {
    const { server, jobs } = await setup(quick);
    expect(server.token).toMatch(/^[0-9a-f]{64}$/);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    expect(server.url({ kind: 'job', id: r.data.id })).toBe(`http://127.0.0.1:${server.port}/live/${r.data.id}?t=${server.token}`);
    await jobs.idle(r.data.id);
  });

  it('refuses a missing or wrong token with 403', async () => {
    const { base, jobs, server } = await setup(quick);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const id = r.data.id;
    const wrong = server.token.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'));
    for (const path of [`/live/${id}`, `/live/${id}?t=${wrong}`, `/live/${id}?t=short`, `/live/${id}?t=`, `/live/${id}/events?t=${wrong}`, `/live/${id}/tile/0/0.png`, `/live/nope?t=x`, `/?t=x`]) {
      const res = await fetch(base + path);
      expect(res.status, path).toBe(403);
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      await res.arrayBuffer();
    }
    // An unknown id and a known one answer the same without the token, so ids cannot be probed.
    const a = await fetch(`${base}/live/${id}`), b = await fetch(`${base}/live/not-an-id`);
    expect([a.status, b.status]).toEqual([403, 403]);
    expect(await a.text()).toBe(await b.text());
  });

  it('refuses a token of a different length without failing', async () => {
    const { base, server, jobs } = await setup(quick);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    for (const t of ['a', server.token + '00', server.token.slice(0, 63), 'x'.repeat(5000)]) {
      const res = await fetch(`${base}/live/${r.data.id}?t=${t}`);
      expect(res.status).toBe(403);
      await res.arrayBuffer();
    }
    // Still serving afterwards.
    expect((await fetch(`${base}/live/${r.data.id}?t=${server.token}`)).status).toBe(200);
  });

  it('refuses a wrong Host header with 403', async () => {
    const { server, jobs } = await setup(quick);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const path = `/live/${r.data.id}?t=${server.token}`;
    expect((await raw(server.port, path, { host: 'evil.test' })).status).toBe(403);
    expect((await raw(server.port, path, { host: `evil.test:${server.port}` })).status).toBe(403);
    expect((await raw(server.port, path, { host: `localhost:${server.port}` })).status).toBe(403);
    expect((await raw(server.port, path, { host: '127.0.0.1' })).status).toBe(403);
    expect((await raw(server.port, path, { host: `127.0.0.1:${server.port}` })).status).toBe(200);
  });

  it('refuses a POST from another Origin, or with none, with 403', async () => {
    const { server, surveys } = await setup(held().run);
    const s = surveys.start(parse([circle('A', 35)]));
    const path = `/live/${s.id}/pause?t=${server.token}`;
    const host = { host: `127.0.0.1:${server.port}` };
    expect((await raw(server.port, path, { ...host, origin: 'http://evil.test' }, 'POST')).status).toBe(403);
    expect((await raw(server.port, path, { ...host, origin: `http://localhost:${server.port}` }, 'POST')).status).toBe(403);
    expect((await raw(server.port, path, { ...host, origin: 'null' }, 'POST')).status).toBe(403);
    expect((await raw(server.port, path, host, 'POST')).status).toBe(403);
    expect(surveys.get(s.id)?.state).toBe('running');
    surveys.cancel(s.id);
  });

  it('serves the page for a known survey and 404 for an unknown one', async () => {
    const { base, q, surveys, server } = await setup(held().run);
    const s = surveys.start(parse([circle('A', 35)]));
    const res = await fetch(`${base}/live/${s.id}${q}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).toBe(page({ id: s.id, token: server.token, name: 'S' }));
    const miss = await fetch(`${base}/live/2026-01-01-0000-nothing${q}`);
    expect(miss.status).toBe(404);
    expect(miss.headers.get('x-content-type-options')).toBe('nosniff');
    await miss.arrayBuffer();
    surveys.cancel(s.id);
  });

  it('hands the page its id, token and name', async () => {
    const seen: { id: string; token: string; name: string }[] = [];
    const d = mkdtempSync(join(tmpdir(), 'klidar-live-server-'));
    const jobs = new JobManager(d, quick, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    const server = await startLiveServer({ jobs, surveys, hub: new LiveHub(jobs, surveys), page: (o) => { seen.push(o); return 'ok'; }, token: 'f'.repeat(64) });
    open.push(server);
    expect(server.token).toBe('f'.repeat(64));
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const res = await fetch(server.url({ kind: 'job', id: r.data.id }));
    expect(await res.text()).toBe('ok');
    expect(seen).toEqual([{ id: r.data.id, token: 'f'.repeat(64), name: 'Two' }]);
  });

  it('answers 404 for paths that try to escape or do not exist', async () => {
    const { base, q, jobs } = await setup(quick);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    for (const path of ['/live/..%2f..%2fetc%2fpasswd', `/live/${r.data.id}/..%2f..`, `/live/${r.data.id}/tile/0/..%2f0.png`, '/live/%2e%2e', '/', '/live', `/live/${r.data.id}/other`, `/live/${r.data.id}/tile/0/x.png`, `/live/${r.data.id}/tile/0/0`]) {
      const res = await fetch(base + path + q);
      expect([403, 404], path).toContain(res.status);
      await res.arrayBuffer();
    }
  });

  it('refuses a method the route does not take', async () => {
    const { server, base, q, jobs } = await setup(quick);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const del = await fetch(`${base}/live/${r.data.id}${q}`, { method: 'DELETE', headers: origin(server) });
    expect([404, 405]).toContain(del.status);
    await del.arrayBuffer();
    const get = await fetch(`${base}/live/${r.data.id}/pause${q}`);
    expect([404, 405]).toContain(get.status);
    await get.arrayBuffer();
  });

  it('streams a snapshot event first', async () => {
    const { base, q, surveys, hub } = await setup(held().run);
    const s = surveys.start(parse([circle('A', 35)]));
    const ac = new AbortController();
    const res = await fetch(`${base}/live/${s.id}/events${q}`, { signal: ac.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/event-stream/);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const reader = res.body!.getReader();
    const { value } = await reader.read();
    const text = new TextDecoder().decode(value);
    expect(text.startsWith('event: snapshot\ndata: ')).toBe(true);
    const first = text.split('\n\n')[0];
    const data = JSON.parse(first.slice(first.indexOf('data: ') + 6));
    expect(data.id).toBe(s.id);
    expect(JSON.stringify(data)).not.toMatch(/"(lat|lng|latitude|longitude)"/);
    expect(hub.clients()).toBe(1);
    ac.abort();
    await reader.cancel().catch(() => {});
    for (let i = 0; i < 50 && hub.clients() > 0; i++) await tick();
    expect(hub.clients()).toBe(0);
    surveys.cancel(s.id);
  });

  it('streams tile and progress events as the scan goes on', async () => {
    const h = held();
    const { base, q, jobs } = await setup(h.run);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    const ac = new AbortController();
    const res = await fetch(`${base}/live/${r.data.id}/events${q}`, { signal: ac.signal });
    const reader = res.body!.getReader();
    let text = new TextDecoder().decode((await reader.read()).value);
    h.release();
    while (!text.includes('event: progress')) text += new TextDecoder().decode((await reader.read()).value);
    const blocks = text.split('\n\n').filter(Boolean);
    expect(blocks[0].startsWith('event: snapshot\n')).toBe(true);
    expect(blocks.some((b) => b.startsWith('event: tile\ndata: '))).toBe(true);
    for (const b of blocks) expect(b).toMatch(/^event: (snapshot|tile|progress)\ndata: [^\n]+$/);
    ac.abort();
    await reader.cancel().catch(() => {});
    await jobs.idle(r.data.id);
  });

  it('answers 404 on events for an unknown id and does not subscribe', async () => {
    const { base, q, hub } = await setup(quick);
    const res = await fetch(`${base}/live/2026-01-01-0000-gone/events${q}`);
    expect(res.status).toBe(404);
    await res.arrayBuffer();
    expect(hub.clients()).toBe(0);
  });

  it('close() ends open event streams without hanging', async () => {
    const { base, q, surveys, hub, server } = await setup(held().run);
    const s = surveys.start(parse([circle('A', 35)]));
    const res = await fetch(`${base}/live/${s.id}/events${q}`);
    const reader = res.body!.getReader();
    await reader.read();
    expect(hub.clients()).toBe(1);
    await server.close();
    open = open.filter((o) => o !== server);
    expect(hub.clients()).toBe(0);
    await reader.cancel().catch(() => {});
    surveys.cancel(s.id);
  });

  it('serves a done tile as PNG and answers 404 for a no-lidar tile', async () => {
    const { base, q, jobs } = await setup(quick);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const res = await fetch(`${base}/live/${r.data.id}/tile/0/0.png${q}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    for (const path of [`/tile/0/1.png`, `/tile/1/0.png`, `/tile/0/99999.png`]) {
      const miss = await fetch(`${base}/live/${r.data.id}${path}${q}`);
      expect(miss.status, path).toBe(404);
      await miss.arrayBuffer();
    }
  });

  it('serves a survey area tile through the area job', async () => {
    const { base, q, surveys } = await setup(quick);
    const s = surveys.start(parse([circle('A', 35), circle('B', 35.1)]));
    await surveys.idle(s.id);
    for (const area of [0, 1]) {
      const res = await fetch(`${base}/live/${s.id}/tile/${area}/0.png${q}`);
      expect(res.status).toBe(200);
      await res.arrayBuffer();
    }
    const miss = await fetch(`${base}/live/${s.id}/tile/2/0.png${q}`);
    expect(miss.status).toBe(404);
    await miss.arrayBuffer();
  });

  it('serves a done tile of an area scan kept inside its survey folder', async () => {
    const { base, q, surveys, jobs } = await setup(quick);
    const s = surveys.start(parse([circle('A', 35)]));
    await surveys.idle(s.id);
    const area = surveys.get(s.id)!.areas[0].jobId!;
    expect(jobs.folder(area).startsWith(surveys.areasDir(s.id))).toBe(true);
    const res = await fetch(`${base}/live/${s.id}/tile/0/0.png${q}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    await res.arrayBuffer();
  });

  it('pause stops a running survey and resume restarts it', async () => {
    const h = held();
    const { base, q, surveys, jobs, server } = await setup(h.run);
    // Wide enough for several tiles, so some are still to read after the pause.
    const s = surveys.start(parse([{ ...circle('A', 35), radius_m: 2500 }]));
    const pause = await fetch(`${base}/live/${s.id}/pause${q}`, { method: 'POST', headers: origin(server) });
    expect(pause.status).toBe(200);
    expect(await pause.json()).toEqual({ ok: true });
    expect(surveys.get(s.id)?.state).toBe('cancelled');
    h.release();
    await tick(30);
    const job = surveys.get(s.id)!.areas[0].jobId!;
    expect(jobs.get(job)?.state).toBe('cancelled');
    h.rearm();
    const resume = await fetch(`${base}/live/${s.id}/resume${q}`, { method: 'POST', headers: origin(server) });
    expect(resume.status).toBe(200);
    expect(await resume.json()).toEqual({ ok: true });
    expect(surveys.get(s.id)?.state).toBe('running');
    expect(jobs.get(job)?.state).toBe('running');
    h.release();
    await surveys.idle(s.id);
    expect(surveys.get(s.id)?.state).toBe('done');
  });

  it('pause and resume a lone scan, and report an error as JSON', async () => {
    const h = held();
    const { base, q, jobs, server } = await setup(h.run);
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    const post = (what: string) => fetch(`${base}/live/${r.data.id}/${what}${q}`, { method: 'POST', headers: origin(server) });
    const p = await post('pause');
    expect(await p.json()).toEqual({ ok: true });
    h.release();
    await jobs.idle(r.data.id);
    expect(jobs.get(r.data.id)?.state).toBe('cancelled');
    const res = await post('resume');
    expect(await res.json()).toEqual({ ok: true });
    await jobs.idle(r.data.id);
    expect(jobs.get(r.data.id)?.state).toBe('done');
    const again = await post('resume');
    expect(again.status).toBe(409);
    const body = await again.json();
    expect(typeof body.error).toBe('string');
    expect(body.ok).toBeUndefined();
  });
});

/** Width, height and grey values of a PNG as encodePng writes it: 8-bit RGB, one IDAT, no row filters. */
function decode(png: Uint8Array): { w: number; h: number; gray: (x: number, y: number) => number } {
  const dv = new DataView(png.buffer, png.byteOffset);
  const w = dv.getUint32(16), h = dv.getUint32(20);
  let o = 8, idat = new Uint8Array(0);
  while (o < png.length) {
    const len = dv.getUint32(o), type = String.fromCharCode(...png.slice(o + 4, o + 8));
    if (type === 'IDAT') idat = png.slice(o + 8, o + 8 + len);
    o += 12 + len;
  }
  const raw = unzlibSync(idat);
  return { w, h, gray: (x, y) => raw[y * (w * 3 + 1) + 1 + x * 3] };
}

describe('tilePng', () => {
  const run = async (runner: TileRunner) => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-live-tile-'));
    const jobs = new JobManager(d, runner, { concurrency: 1, retries: 0 });
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    return { jobs, id: r.data.id };
  };

  it('turns a saved overview into a grey PNG, and null without one', async () => {
    const { jobs, id } = await run(quick);
    const png = tilePng(jobs, id, 0);
    expect(png).not.toBeNull();
    expect([...png!.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const img = decode(png!);
    // The 1,800 m core at 50 m a cell: 36 cells a side.
    expect(Math.abs(img.w - 36)).toBeLessThanOrEqual(1);
    expect(Math.abs(img.h - 36)).toBeLessThanOrEqual(1);
    expect(img.gray(10, 10)).toBe(120);
    expect(tilePng(jobs, id, 0)).toBe(png);
    expect(tilePng(jobs, id, 1)).toBeNull();
    expect(tilePng(jobs, 'missing', 0)).toBeNull();
  });

  it('shrinks a full-size overview to a small image', async () => {
    // 2 m a cell, as a small survey area gets: about 1,000 cells a side.
    const big: TileRunner = async (t) => ({ candidates: [], sources: ['S'], ...(t.idx === 0 ? { overview: overviewOf(t, 2, (lng) => Math.round(((lng + 95) * 1e4) % 256)) } : {}) });
    const { jobs, id } = await run(big);
    expect(jobs.overview(id, 0)!.w).toBeGreaterThanOrEqual(1000);
    const png = tilePng(jobs, id, 0)!;
    const img = decode(png);
    expect(Math.max(img.w, img.h)).toBeLessThanOrEqual(TILE_PX);
    expect(Math.max(img.w, img.h)).toBeGreaterThanOrEqual(TILE_PX - 1);
    expect(png.length).toBeLessThan(100_000);
  });

  it('crops the overview to the tile core, so the image lines up with the tile drawn on the page', async () => {
    // Inside the core: mid grey, with a dark spot near the south-west corner. The overlap round it: white.
    let spot: [number, number] = [0, 0];
    const marked: TileRunner = async (t) => {
      if (t.idx !== 0) return { candidates: [], sources: ['S'] };
      const [w, s, e, n] = t.core;
      spot = [w + 0.08 * (e - w), s + 0.08 * (n - s)];
      const metres = (lng: number, lat: number) => Math.hypot((lng - spot[0]) * 111000 * Math.cos((lat * Math.PI) / 180), (lat - spot[1]) * 111000);
      return { candidates: [], sources: ['S'], overview: overviewOf(t, 2, (lng, lat) => (!inCore(lng, lat, t.core) ? 255 : metres(lng, lat) < 45 ? 0 : 128)) };
    };
    const { jobs, id } = await run(marked);
    const img = decode(tilePng(jobs, id, 0)!);
    let max = 0, n = 0, sx = 0, sy = 0;
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
      const g = img.gray(x, y);
      max = Math.max(max, g);
      if (g < 64) { n++; sx += x + 0.5; sy += y + 0.5; }
    }
    // None of the white overlap is left, even along the edges.
    expect(max).toBeLessThan(160);
    // The spot sits 8% in from the west and 8% up from the south of the core, as it does on the page
    // (stretching the whole window into the core would put it near 12%).
    expect(n).toBeGreaterThan(4);
    expect(Math.abs(sx / n / img.w - 0.08)).toBeLessThan(0.01);
    expect(Math.abs(sy / n / img.h - 0.92)).toBeLessThan(0.01);
  });
});

describe('live server port', () => {
  const make = () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-live-port-'));
    const jobs = new JobManager(d, quick, { concurrency: 1, retries: 0 });
    const surveys = new SurveyManager(d, jobs);
    return { jobs, surveys, hub: new LiveHub(jobs, surveys), page };
  };
  /** A port nothing is listening on: bind one, note it, let it go. */
  const freePort = async () => {
    const { createServer } = await import('node:net');
    const s = createServer();
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
    const p = (s.address() as { port: number }).port;
    await new Promise<void>((r) => s.close(() => r()));
    return p;
  };

  it('listens on the port it is asked for', async () => {
    const p = await freePort();
    const s = await startLiveServer({ ...make(), port: p, token: 'c'.repeat(64) });
    open.push(s);
    expect(s.port).toBe(p);
    expect(s.address).toBe('127.0.0.1');
  });

  it('takes the same port and token again after a close', async () => {
    const deps = make();
    const first = await startLiveServer({ ...deps, token: 'd'.repeat(64) });
    const port = first.port;
    await first.close();
    const again = await startLiveServer({ ...deps, port, token: 'd'.repeat(64) });
    open.push(again);
    expect([again.port, again.token]).toEqual([port, 'd'.repeat(64)]);
  });

  it('falls back to a free port and a fresh token when the one asked for is taken, and checks Host on the new port', async () => {
    const { createServer } = await import('node:net');
    const squatter = createServer();
    await new Promise<void>((r) => squatter.listen(0, '127.0.0.1', () => r()));
    const taken = (squatter.address() as { port: number }).port;
    try {
      const deps = make();
      const s = await startLiveServer({ ...deps, port: taken, token: 'e'.repeat(64) });
      open.push(s);
      expect(s.port).not.toBe(taken);
      expect(s.port).toBeGreaterThan(0);
      // Whoever holds the old port may have seen the old token in an open page's retry; it dies here.
      expect(s.token).not.toBe('e'.repeat(64));
      expect(s.token).toMatch(/^[0-9a-f]{64}$/);
      expect(s.address).toBe('127.0.0.1');
      const r = deps.jobs.start(TWO, { name: 'Two' });
      if ('error' in r) throw new Error(r.error);
      await deps.jobs.idle(r.data.id);
      const path = `/live/${r.data.id}?t=${s.token}`;
      const host = { host: `127.0.0.1:${s.port}` };
      expect((await raw(s.port, path, host)).status).toBe(200);
      expect((await raw(s.port, `/live/${r.data.id}?t=${'e'.repeat(64)}`, host)).status).toBe(403);
      // The port it was asked for is not the one it checks against.
      expect((await raw(s.port, path, { host: `127.0.0.1:${taken}` })).status).toBe(403);
      expect(s.url({ kind: 'job', id: r.data.id })).toBe(`http://127.0.0.1:${s.port}/live/${r.data.id}?t=${s.token}`);
    } finally {
      await new Promise<void>((r) => squatter.close(() => r()));
    }
  });

  it('falls back to a free port and a fresh token on any listen error for the port asked for', async () => {
    const net = await import('node:net');
    const p = await freePort();
    const listen = net.Server.prototype.listen;
    const spy = vi.spyOn(net.Server.prototype, 'listen').mockImplementation(function (this: import('node:net').Server, ...args: unknown[]) {
      if (args[0] === p) {
        process.nextTick(() => this.emit('error', Object.assign(new Error('address not available'), { code: 'EADDRNOTAVAIL' })));
        return this;
      }
      return (listen as (...a: unknown[]) => import('node:net').Server).apply(this, args);
    } as typeof listen);
    try {
      const s = await startLiveServer({ ...make(), port: p, token: '6'.repeat(64) });
      open.push(s);
      expect(s.port).not.toBe(p);
      expect(s.token).not.toBe('6'.repeat(64));
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps the token when it gets the port it asked for', async () => {
    const p = await freePort();
    const s = await startLiveServer({ ...make(), port: p, token: '7'.repeat(64) });
    open.push(s);
    expect([s.port, s.token]).toEqual([p, '7'.repeat(64)]);
  });

  it('ignores a port outside 1024..65535 and takes a free one', async () => {
    for (const port of [80, 70000, 1.5, -1]) {
      const s = await startLiveServer({ ...make(), port, token: 'f'.repeat(64) });
      open.push(s);
      expect(s.port, String(port)).toBeGreaterThan(1023);
      expect(s.port).not.toBe(port);
    }
  });
});
