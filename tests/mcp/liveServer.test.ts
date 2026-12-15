// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { JobManager, type TileRunner, type TileOutcome } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { parseSurvey } from '../../mcp/surveyFile';
import { LiveHub } from '../../mcp/live/hub';
import { startLiveServer, type LiveServer } from '../../mcp/live/server';
import { tilePng } from '../../mcp/live/tileImage';
import type { HuntTile } from '../../src/hunt/tiles';

const centre = (t: HuntTile): [number, number] => [(t.core[0] + t.core[2]) / 2, (t.core[1] + t.core[3]) / 2];
const overview = { gray: new Uint8Array([0, 80, 160, 255]), w: 2, h: 2, factor: 2, win: { x0: 0, y0: 0, w: 2, h: 2, zone: 15 } };

/** Tile 0 has lidar and an overview; every other tile has none. */
const quick: TileRunner = async (t): Promise<TileOutcome> => {
  const [lng, lat] = centre(t);
  return {
    candidates: [{ lat, lng, outline: [[lng, lat]], score: 70, height_m: 1.2, diameter_m: 18, evidence: [], alt: 'Unknown' }],
    sources: ['S'],
    ...(t.idx === 0 ? { overview } : {}),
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
const setup = async (runner: TileRunner) => {
  const d = mkdtempSync(join(tmpdir(), 'klidar-live-server-'));
  const jobs = new JobManager(d, runner, { concurrency: 1, retries: 0 });
  const surveys = new SurveyManager(d, jobs, { areasAtOnce: 1 });
  const hub = new LiveHub(jobs, surveys);
  const server = await startLiveServer({ jobs, surveys, hub, page });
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

describe('tilePng', () => {
  it('turns a saved overview into a grey PNG, and null without one', async () => {
    const d = mkdtempSync(join(tmpdir(), 'klidar-live-tile-'));
    const jobs = new JobManager(d, quick, { concurrency: 1, retries: 0 });
    const r = jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await jobs.idle(r.data.id);
    const png = tilePng(jobs, r.data.id, 0);
    expect(png).not.toBeNull();
    expect([...png!.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const dv = new DataView(png!.buffer, png!.byteOffset);
    expect([dv.getUint32(16), dv.getUint32(20)]).toEqual([2, 2]);
    expect(tilePng(jobs, r.data.id, 0)).toBe(png);
    expect(tilePng(jobs, r.data.id, 1)).toBeNull();
    expect(tilePng(jobs, 'missing', 0)).toBeNull();
  });
});
