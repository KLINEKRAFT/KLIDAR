// @vitest-environment node
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultStatePath, loadLiveState, saveLiveState, MAX_AGE_MS } from '../../mcp/live/state';

const posix = process.platform !== 'win32';
const TOKEN = 'ab'.repeat(32);
const NOW = Date.parse('2026-12-15T12:00:00Z');

const tmp = () => mkdtempSync(join(tmpdir(), 'klidar-live-state-'));
/** A state file written the way a person or another program might, with a chosen mode. */
const plant = (path: string, body: unknown, mode = 0o600) => {
  writeFileSync(path, typeof body === 'string' ? body : JSON.stringify(body));
  chmodSync(path, mode);
};
const good = (over: Record<string, unknown> = {}) => ({ port: 41234, token: TOKEN, created: new Date(NOW - 1000).toISOString(), ...over });

describe('live view state', () => {
  it('lives in ~/.klidar/live-view.json unless KLIDAR_LIVE_STATE says otherwise', () => {
    expect(defaultStatePath({})).toBe(join(homedir(), '.klidar', 'live-view.json'));
    expect(defaultStatePath({ KLIDAR_LIVE_STATE: '/x/y.json' })).toBe('/x/y.json');
    expect(defaultStatePath({ KLIDAR_LIVE_STATE: '' })).toBe(join(homedir(), '.klidar', 'live-view.json'));
  });

  it('round-trips a saved state', () => {
    const path = join(tmp(), 'live-view.json');
    const state = { port: 41234, token: TOKEN, created: new Date(NOW - 5000).toISOString() };
    expect(saveLiveState(path, state)).toEqual({ data: true });
    expect(loadLiveState(path, NOW)).toEqual({ state, loaded: true });
  });

  it.skipIf(!posix)('writes the file 0600 inside a new 0700 folder', () => {
    const dir = join(tmp(), 'nested', '.klidar');
    const path = join(dir, 'live-view.json');
    expect(saveLiveState(path, good())).toEqual({ data: true });
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it('leaves no temp file behind and replaces the old file', () => {
    const dir = tmp();
    const path = join(dir, 'live-view.json');
    saveLiveState(path, good({ port: 40000 }));
    saveLiveState(path, good({ port: 40001 }));
    expect(readdirSync(dir)).toEqual(['live-view.json']);
    expect(JSON.parse(readFileSync(path, 'utf8')).port).toBe(40001);
  });

  it('makes a fresh token and port 0 when there is no file', () => {
    const r = loadLiveState(join(tmp(), 'missing', 'live-view.json'), NOW);
    expect(r.loaded).toBe(false);
    expect(r.state.port).toBe(0);
    expect(r.state.token).toMatch(/^[0-9a-f]{64}$/);
    expect(Date.parse(r.state.created)).toBe(NOW);
    // Each fresh token is new.
    expect(loadLiveState(join(tmp(), 'x.json'), NOW).state.token).not.toBe(r.state.token);
  });

  const rejected: [string, unknown][] = [
    ['invalid JSON', '{"port": 41234, "tok'],
    ['not an object', '[1,2]'],
    ['a short token', good({ token: 'ab'.repeat(16) })],
    ['an upper-case token', good({ token: TOKEN.toUpperCase() })],
    ['a non-hex token', good({ token: 'zz'.repeat(32) })],
    ['a missing token', good({ token: undefined })],
    ['a port below 1024', good({ port: 80 })],
    ['a port above 65535', good({ port: 70000 })],
    ['a fractional port', good({ port: 41234.5 })],
    ['a string port', good({ port: '41234' })],
    ['a 31-day-old file', good({ created: new Date(NOW - 31 * 24 * 3600 * 1000).toISOString() })],
    ['a bad time', good({ created: 'yesterday' })],
    ['a time in the future', good({ created: new Date(NOW + 24 * 3600 * 1000).toISOString() })],
  ];
  for (const [what, body] of rejected) {
    it(`ignores ${what} and makes a fresh token`, () => {
      const path = join(tmp(), 'live-view.json');
      plant(path, body);
      const r = loadLiveState(path, NOW);
      expect(r.loaded).toBe(false);
      expect(r.state.port).toBe(0);
      expect(r.state.token).toMatch(/^[0-9a-f]{64}$/);
      expect(r.state.token).not.toBe(TOKEN);
    });
  }

  it('accepts a file just under 30 days old', () => {
    const path = join(tmp(), 'live-view.json');
    plant(path, good({ created: new Date(NOW - MAX_AGE_MS + 60_000).toISOString() }));
    expect(loadLiveState(path, NOW).loaded).toBe(true);
  });

  it.skipIf(!posix)('does not trust a file others can read or write', () => {
    for (const mode of [0o644, 0o640, 0o604, 0o660, 0o606]) {
      const path = join(tmp(), 'live-view.json');
      plant(path, good(), mode);
      const r = loadLiveState(path, NOW);
      expect(r.loaded, mode.toString(8)).toBe(false);
      expect(r.state.token).not.toBe(TOKEN);
    }
  });

  it.skipIf(!posix)('does not follow a link at the state path, even to a sound file', () => {
    const dir = tmp();
    const real = join(dir, 'real.json');
    plant(real, good());
    expect(loadLiveState(real, NOW).loaded).toBe(true);
    const path = join(dir, 'live-view.json');
    symlinkSync(real, path);
    const r = loadLiveState(path, NOW);
    expect(r.loaded).toBe(false);
    expect(r.state.token).not.toBe(TOKEN);
  });

  it.skipIf(!posix)('does not trust a file owned by another user', () => {
    const path = join(tmp(), 'live-view.json');
    plant(path, good());
    const me = process.getuid!();
    expect(loadLiveState(path, NOW, me).loaded).toBe(true);
    expect(loadLiveState(path, NOW, me + 1).loaded).toBe(false);
  });

  it.skipIf(!posix)('tightens its own folder to 0700 when others can write to it', () => {
    const dir = join(tmp(), '.klidar');
    mkdirSync(dir);
    chmodSync(dir, 0o777);
    const path = join(dir, 'live-view.json');
    expect(saveLiveState(path, good())).toEqual({ data: true });
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(loadLiveState(path, NOW).loaded).toBe(true);
  });

  it.skipIf(!posix)('does not save into a folder others can write to and it does not own, or a shared sticky one', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dir = join(tmp(), '.klidar');
    mkdirSync(dir);
    chmodSync(dir, 0o777);
    const r = saveLiveState(join(dir, 'live-view.json'), good(), process.getuid!() + 1);
    expect('error' in r).toBe(true);
    expect(existsSync(join(dir, 'live-view.json'))).toBe(false);
    expect(statSync(dir).mode & 0o777).toBe(0o777);
    const shared = join(tmp(), 'shared');
    mkdirSync(shared);
    chmodSync(shared, 0o1777);
    expect('error' in saveLiveState(join(shared, 'live-view.json'), good())).toBe(true);
    expect(statSync(shared).mode & 0o7777).toBe(0o1777);
    expect(readdirSync(shared)).toEqual([]);
    errors.mockRestore();
  });

  it('removes its temp file when the rename fails', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const dir = tmp();
    const path = join(dir, 'live-view.json');
    // A folder where the file should go: the write works, the rename cannot replace it.
    mkdirSync(join(path, 'inside'), { recursive: true });
    const r = saveLiveState(path, good());
    expect('error' in r).toBe(true);
    expect(readdirSync(dir)).toEqual(['live-view.json']);
    for (const call of errors.mock.calls) expect(call.join(' ')).not.toContain(TOKEN);
    errors.mockRestore();
  });

  it('never throws when the folder cannot be made, and says why', () => {
    const dir = tmp();
    const file = join(dir, 'a-file');
    writeFileSync(file, 'x');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = saveLiveState(join(file, 'live-view.json'), good());
    expect('error' in r).toBe(true);
    expect(existsSync(join(file, 'live-view.json'))).toBe(false);
    for (const call of errors.mock.calls) expect(call.join(' ')).not.toContain(TOKEN);
    errors.mockRestore();
  });
});
