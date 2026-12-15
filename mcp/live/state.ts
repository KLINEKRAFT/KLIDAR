// The live view's address, kept between connector starts so a page left open reconnects after Claude
// Desktop restarts. The file holds the port and the token, so it is made readable by this Mac user only,
// and a file that others could read is not trusted. It never goes in the reports folder, which may sync.
import { chmodSync, closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, basename } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { Result } from '../jobs.js';

export interface LiveState {
  /** The port the live view last listened on, or 0 for any free port. */
  port: number;
  /** 32 random bytes as 64 lower-case hex characters. */
  token: string;
  /** When this token was made (ISO time); the token is replaced once it is 30 days old. */
  created: string;
}

export const MAX_AGE_MS = 30 * 24 * 3600 * 1000;
/** Clocks drift a little; a file stamped slightly ahead of now is still fine. */
const SKEW_MS = 5 * 60 * 1000;
const TOKEN = /^[0-9a-f]{64}$/;

export function defaultStatePath(env: NodeJS.ProcessEnv = process.env): string {
  return env.KLIDAR_LIVE_STATE || join(homedir(), '.klidar', 'live-view.json');
}

export function freshLiveState(now = Date.now()): LiveState {
  return { port: 0, token: randomBytes(32).toString('hex'), created: new Date(now).toISOString() };
}

function valid(v: unknown, now: number): LiveState | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const { port, token, created } = v as Record<string, unknown>;
  if (typeof token !== 'string' || !TOKEN.test(token)) return null;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1024 || port > 65535) return null;
  if (typeof created !== 'string') return null;
  const at = Date.parse(created);
  if (!Number.isFinite(at) || at > now + SKEW_MS || now - at >= MAX_AGE_MS) return null;
  return { port, token, created };
}

/**
 * The saved state if the file is there, readable by this user only and sound; otherwise a fresh token on
 * any free port. `loaded` says which. Never throws.
 */
const posix = process.platform !== 'win32';
const myUid = (): number | undefined => (posix && process.getuid ? process.getuid() : undefined);

export function loadLiveState(path: string, now = Date.now(), uid = myUid()): { state: LiveState; loaded: boolean } {
  try {
    const st = lstatSync(path);
    // A link, a file someone else owns or a file others can read is not ours to trust.
    if (!st.isFile()) return { state: freshLiveState(now), loaded: false };
    if (posix && ((st.mode & 0o077) !== 0 || (uid !== undefined && st.uid !== uid))) return { state: freshLiveState(now), loaded: false };
    const state = valid(JSON.parse(readFileSync(path, 'utf8')), now);
    if (state) return { state, loaded: true };
  } catch {
    // Missing or unreadable: start afresh.
  }
  return { state: freshLiveState(now), loaded: false };
}

/** Write the state atomically (a temp file in the same folder, then a rename), 0600 in a 0700 folder. Never throws. */
export function saveLiveState(path: string, state: LiveState, uid = myUid()): Result<true> {
  const dir = dirname(path);
  const temp = join(dir, `.${basename(path)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  let fd: number | null = null;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (posix) {
      // A folder others can write to could have the file swapped. Tighten our own; never save into anyone
      // else's, or into a shared one such as /tmp (sticky).
      const d = lstatSync(dir);
      if (!d.isDirectory()) throw Object.assign(new Error('not a folder'), { code: 'ENOTDIR' });
      if ((d.mode & 0o022) !== 0) {
        if ((d.mode & 0o1000) !== 0 || (uid !== undefined && d.uid !== uid)) throw Object.assign(new Error('folder not private'), { code: 'EUNSAFE' });
        chmodSync(dir, 0o700);
      }
    }
    fd = openSync(temp, 'wx', 0o600);
    writeSync(fd, JSON.stringify({ port: state.port, token: state.token, created: state.created }) + '\n');
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    renameSync(temp, path);
    return { data: true };
  } catch (e) {
    if (fd !== null) { try { closeSync(fd); } catch { /* already closed */ } }
    try { rmSync(temp, { force: true }); } catch { /* nothing to remove */ }
    // The code only: the message would hold the path, which is harmless, but never the token.
    const code = (e as NodeJS.ErrnoException)?.code ?? 'unknown error';
    console.error(`klidar: live view address not saved (${code})`);
    return { error: `The live view address could not be saved (${code}).` };
  }
}
