// @vitest-environment node
import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JobManager, type TileRunner, type TileOutcome } from '../../mcp/jobs';
import { SurveyManager } from '../../mcp/surveys';
import { createLiveController, type LiveController } from '../../mcp/live/controller';
import type { LiveServer, LiveServerDeps } from '../../mcp/live/server';
import { saveLiveState } from '../../mcp/live/state';

const TWO = { west: -95, south: 35, east: -94.98, north: 35.001 };
const quick: TileRunner = async (): Promise<TileOutcome> => ({ candidates: [], sources: ['S'] });
const page = (o: { id: string; token: string; name: string }) => `<p>${o.id}</p>`;
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const managers = () => {
  const d = mkdtempSync(join(tmpdir(), 'klidar-live-ctl-'));
  const jobs = new JobManager(d, quick, { concurrency: 1, retries: 0 });
  return { jobs, surveys: new SurveyManager(d, jobs) };
};
const statePath = () => join(mkdtempSync(join(tmpdir(), 'klidar-live-ctl-state-')), '.klidar', 'live-view.json');
const recent = () => new Date(Date.now() - 60_000).toISOString();

/** A start that records what it was given and hands back a stand-in server. */
const fakeStart = (opts: { fail?: number; port?: number } = {}) => {
  let failures = opts.fail ?? 0;
  const calls: LiveServerDeps[] = [];
  const closed: LiveServer[] = [];
  const start = async (deps: LiveServerDeps): Promise<LiveServer> => {
    calls.push(deps);
    await tick();
    if (failures > 0) { failures--; throw new Error('EADDRNOTAVAIL'); }
    const port = opts.port ?? (deps.port || 45678);
    const token = deps.token!;
    const s: LiveServer = {
      port, token, address: '127.0.0.1',
      url: (t) => `http://127.0.0.1:${port}/live/${t.id}?t=${token}`,
      reportUrl: (id) => `http://127.0.0.1:${port}/report/${id}?t=${token}`,
      close: async () => { closed.push(s); },
    };
    return s;
  };
  return { start, calls, closed };
};

let made: LiveController[] = [];
const controller = (o: Partial<Parameters<typeof createLiveController>[0]> & { statePath: string }) => {
  const c = createLiveController({ ...managers(), page, ...o });
  made.push(c);
  return c;
};
afterEach(async () => {
  await Promise.all(made.map((c) => c.close()));
  made = [];
  vi.restoreAllMocks();
});

describe('live controller', () => {
  it('starts the server once for two calls at the same time', async () => {
    const f = fakeStart();
    const c = controller({ statePath: statePath(), start: f.start });
    expect(c.server()).toBeNull();
    const [a, b] = await Promise.all([c.ensureServer(), c.ensureServer()]);
    expect(a).toBe(b);
    expect(f.calls).toHaveLength(1);
    expect(await c.ensureServer()).toBe(a);
    expect(f.calls).toHaveLength(1);
    expect(c.server()).toBe(a);
  });

  it('passes its page routes to the server', async () => {
    const f = fakeStart();
    const routes = [() => false];
    const c = controller({ statePath: statePath(), start: f.start, routes });
    await c.ensureServer();
    expect(f.calls[0].routes).toBe(routes);
  });

  it('tries again after a start that failed', async () => {
    const f = fakeStart({ fail: 1 });
    const c = controller({ statePath: statePath(), start: f.start });
    await expect(c.ensureServer()).rejects.toThrow();
    expect(c.server()).toBeNull();
    const s = await c.ensureServer();
    expect(f.calls).toHaveLength(2);
    expect(c.server()).toBe(s);
  });

  it('calls onStart once the server is up, so the index gets its link', async () => {
    const f = fakeStart();
    const seen: (LiveServer | null)[] = [];
    const c = controller({ statePath: statePath(), start: f.start, onStart: () => seen.push(c.server()) });
    const s = await c.ensureServer();
    expect(seen).toEqual([s]);
    expect(c.url({ kind: 'job', id: 'x' })).toBe(s.url({ kind: 'job', id: 'x' }));
  });

  it('url() is null before the server is up', () => {
    const c = controller({ statePath: statePath(), start: fakeStart().start });
    expect(c.url({ kind: 'job', id: 'x' })).toBeNull();
  });

  it('saves a fresh token and the port on the first start', async () => {
    const path = statePath();
    const f = fakeStart({ port: 45001 });
    const c = controller({ statePath: path, start: f.start });
    const s = await c.ensureServer();
    expect(f.calls[0].port).toBeUndefined();
    expect(f.calls[0].token).toMatch(/^[0-9a-f]{64}$/);
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    expect(saved).toMatchObject({ port: 45001, token: s.token });
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('reuses the saved port and token, and keeps when the token was made', async () => {
    const path = statePath();
    const created = recent();
    saveLiveState(path, { port: 45002, token: 'a1'.repeat(32), created });
    const f = fakeStart({ port: 45003 });
    const c = controller({ statePath: path, start: f.start });
    await c.ensureServer();
    expect(f.calls[0]).toMatchObject({ port: 45002, token: 'a1'.repeat(32) });
    // The port moved; the token and its age did not.
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ port: 45003, token: 'a1'.repeat(32), created });
  });

  it('replaces a token that is 31 days old', async () => {
    const path = statePath();
    const old = new Date(Date.now() - 31 * 24 * 3600 * 1000).toISOString();
    saveLiveState(path, { port: 45004, token: 'b2'.repeat(32), created: old });
    const f = fakeStart();
    const c = controller({ statePath: path, start: f.start });
    const s = await c.ensureServer();
    expect(s.token).not.toBe('b2'.repeat(32));
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    expect(saved.token).toBe(s.token);
    expect(Date.parse(saved.created)).toBeGreaterThan(Date.parse(old));
  });

  describe('autoStart', () => {
    it('starts when the live view was used before and something resumed', async () => {
      const path = statePath();
      saveLiveState(path, { port: 45005, token: 'c3'.repeat(32), created: recent() });
      const f = fakeStart();
      const c = controller({ statePath: path, start: f.start });
      expect(await c.autoStart(['2026-12-15-1200-a'])).toBe(true);
      expect(f.calls).toHaveLength(1);
      expect(c.server()?.token).toBe('c3'.repeat(32));
    });

    it('does not start when nothing resumed', async () => {
      const path = statePath();
      saveLiveState(path, { port: 45006, token: 'd4'.repeat(32), created: recent() });
      const f = fakeStart();
      const c = controller({ statePath: path, start: f.start });
      expect(await c.autoStart([])).toBe(false);
      expect(f.calls).toHaveLength(0);
      expect(c.server()).toBeNull();
    });

    it('does not start when the live view was never used', async () => {
      const path = statePath();
      const f = fakeStart();
      const c = controller({ statePath: path, start: f.start });
      expect(await c.autoStart(['2026-12-15-1200-a'])).toBe(false);
      expect(f.calls).toHaveLength(0);
      expect(existsSync(path)).toBe(false);
    });

    it.skipIf(process.platform === 'win32')('does not start from a state file others can read', async () => {
      const path = statePath();
      saveLiveState(path, { port: 45007, token: 'e5'.repeat(32), created: recent() });
      chmodSync(path, 0o644);
      const f = fakeStart();
      const c = controller({ statePath: path, start: f.start });
      expect(await c.autoStart(['x'])).toBe(false);
      expect(f.calls).toHaveLength(0);
    });

    it('does not start from a stale or broken state file', async () => {
      for (const body of ['not json', JSON.stringify({ port: 45008, token: 'f6'.repeat(32), created: new Date(Date.now() - 31 * 86400_000).toISOString() })]) {
        const path = statePath();
        saveLiveState(path, { port: 45008, token: 'f6'.repeat(32), created: recent() });
        writeFileSync(path, body);
        const f = fakeStart();
        const c = controller({ statePath: path, start: f.start });
        expect(await c.autoStart(['x'])).toBe(false);
        expect(f.calls).toHaveLength(0);
      }
    });

    it('reports false and does not throw when the start fails', async () => {
      const path = statePath();
      saveLiveState(path, { port: 45009, token: 'a7'.repeat(32), created: recent() });
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      const f = fakeStart({ fail: 1 });
      const c = controller({ statePath: path, start: f.start });
      expect(await c.autoStart(['x'])).toBe(false);
      for (const call of errors.mock.calls) expect(call.join(' ')).not.toContain('a7'.repeat(32));
      // A later open_live_view can still start it.
      await c.ensureServer();
      expect(f.calls).toHaveLength(2);
    });
  });

  describe('close', () => {
    it('closes the server once it is up', async () => {
      const f = fakeStart();
      const c = controller({ statePath: statePath(), start: f.start });
      const s = await c.ensureServer();
      await c.close();
      expect(f.closed).toEqual([s]);
      expect(c.server()).toBeNull();
    });

    it('is fine when the server never started', async () => {
      const f = fakeStart();
      const c = controller({ statePath: statePath(), start: f.start });
      await expect(c.close()).resolves.toBeUndefined();
      expect(f.calls).toHaveLength(0);
    });

    it('waits for a start in progress, then closes it', async () => {
      const f = fakeStart();
      const c = controller({ statePath: statePath(), start: f.start });
      const starting = c.ensureServer();
      await c.close();
      const s = await starting;
      expect(f.closed).toEqual([s]);
    });

    it('is fine when the start in progress fails', async () => {
      const f = fakeStart({ fail: 1 });
      const c = controller({ statePath: statePath(), start: f.start });
      const starting = c.ensureServer().catch(() => null);
      await expect(c.close()).resolves.toBeUndefined();
      expect(await starting).toBeNull();
    });
  });
});

describe('live view reconnect across a restart', () => {
  it('answers the old page address after the connector starts again, and still refuses a wrong token', async () => {
    const path = statePath();
    const writes: string[] = [];
    const errors = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { writes.push(a.map(String).join(' ')); });
    const realWrite = process.stdout.write.bind(process.stdout);
    const out = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      writes.push(String(chunk));
      return (realWrite as (...x: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stdout.write);

    const m = managers();
    const r = m.jobs.start(TWO, { name: 'Two' });
    if ('error' in r) throw new Error(r.error);
    await m.jobs.idle(r.data.id);
    const target = { kind: 'job' as const, id: r.data.id };

    const before = createLiveController({ ...m, page, statePath: path });
    made.push(before);
    const first = await before.ensureServer();
    const url = first.url(target);
    const events = url.replace(`/live/${r.data.id}?`, `/live/${r.data.id}/events?`);
    const ac = new AbortController();
    const res = await fetch(events, { signal: ac.signal });
    expect(res.status).toBe(200);
    const text = new TextDecoder().decode((await res.body!.getReader().read()).value);
    expect(text.startsWith('event: snapshot\n')).toBe(true);
    ac.abort();
    await before.close();
    await expect(fetch(events)).rejects.toThrow();

    // Claude Desktop starts again: a new controller reading the same file.
    const after = createLiveController({ ...m, page, statePath: path });
    made.push(after);
    expect(await after.autoStart([r.data.id])).toBe(true);
    const again = after.server()!;
    expect([again.port, again.token]).toEqual([first.port, first.token]);
    const ac2 = new AbortController();
    const res2 = await fetch(events, { signal: ac2.signal });
    expect(res2.status).toBe(200);
    const text2 = new TextDecoder().decode((await res2.body!.getReader().read()).value);
    expect(text2.startsWith('event: snapshot\n')).toBe(true);
    ac2.abort();
    const page2 = await fetch(url);
    expect(page2.status).toBe(200);
    await page2.arrayBuffer();

    const wrong = first.token.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'));
    const bad = await fetch(events.replace(first.token, wrong));
    expect(bad.status).toBe(403);
    await bad.arrayBuffer();

    for (const w of writes) {
      expect(w).not.toContain(first.token);
      expect(w).not.toContain(url);
    }
    errors.mockRestore();
    out.mockRestore();
  });

  it('moves to a free port with a fresh token when the saved port is taken, saves both, and refuses the old token', async () => {
    const { createServer } = await import('node:net');
    const squatter = createServer();
    await new Promise<void>((res) => squatter.listen(0, '127.0.0.1', () => res()));
    const taken = (squatter.address() as { port: number }).port;
    try {
      const path = statePath();
      const created = new Date(Date.now() - 5 * 86400_000).toISOString();
      saveLiveState(path, { port: taken, token: '9f'.repeat(32), created });
      const m = managers();
      const r = m.jobs.start(TWO, { name: 'Two' });
      if ('error' in r) throw new Error(r.error);
      await m.jobs.idle(r.data.id);
      const c = createLiveController({ ...m, page, statePath: path });
      made.push(c);
      const s = await c.ensureServer();
      expect(s.port).not.toBe(taken);
      expect(s.token).not.toBe('9f'.repeat(32));
      const saved = JSON.parse(readFileSync(path, 'utf8'));
      expect(saved).toMatchObject({ port: s.port, token: s.token });
      expect(Date.parse(saved.created)).toBeGreaterThan(Date.parse(created));
      const ok = await fetch(s.url({ kind: 'job', id: r.data.id }));
      expect(ok.status).toBe(200);
      await ok.arrayBuffer();
      const old = await fetch(`http://127.0.0.1:${s.port}/live/${r.data.id}?t=${'9f'.repeat(32)}`);
      expect(old.status).toBe(403);
      await old.arrayBuffer();
    } finally {
      await new Promise<void>((res) => squatter.close(() => res()));
    }
  });

});
