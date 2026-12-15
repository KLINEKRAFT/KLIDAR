import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { workerPool, type WorkerLike } from '../../mcp/pool';
import type { HuntTile } from '../../src/hunt/tiles';

/** A stand-in for a worker thread: answers when told to, or never. */
class FakeWorker extends EventEmitter implements WorkerLike {
  sent: { id: number }[] = [];
  terminated = false;
  postMessage(m: { id: number }) { this.sent.push(m); }
  async terminate() { this.terminated = true; return 0; }
  answer(out: unknown) { const m = this.sent[this.sent.length - 1]; this.emit('message', { id: m.id, out }); }
}

const tile = { idx: 0 } as unknown as HuntTile;
const opts = { minScore: 50, overviewFactor: 8 };

function setup(size: number, tileLimitMs = 1000) {
  const made: FakeWorker[] = [];
  const pool = workerPool(new URL('file:///x.mjs'), size, { tileLimitMs, makeWorker: () => { const w = new FakeWorker(); made.push(w); return w; } });
  return { pool, made };
}

afterEach(() => { vi.useRealTimers(); });

describe('scan worker pool', () => {
  it('passes a tile to a worker and returns its answer', async () => {
    const { pool, made } = setup(1);
    const p = pool(tile, opts);
    await Promise.resolve();
    made[0].answer({ candidates: [], sources: [] });
    await expect(p).resolves.toEqual({ candidates: [], sources: [] });
  });

  it('gives up on a tile that never answers, replaces its worker, and goes on with the next tile', async () => {
    vi.useFakeTimers();
    const { pool, made } = setup(1, 1000);
    const stuck = pool(tile, opts);
    const next = pool(tile, opts);
    await vi.advanceTimersByTimeAsync(1001);
    await expect(stuck).resolves.toEqual({ error: 'timeout' });
    expect(made[0].terminated).toBe(true);
    // The only worker was stuck; the second tile runs on its replacement.
    expect(made).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(0);
    made[1].answer({ candidates: [], sources: ['P'] });
    await expect(next).resolves.toEqual({ candidates: [], sources: ['P'] });
  });

  it('a late answer from a worker that was given up on is ignored', async () => {
    vi.useFakeTimers();
    const { pool, made } = setup(1, 1000);
    const stuck = pool(tile, opts);
    await vi.advanceTimersByTimeAsync(1001);
    made[0].answer({ candidates: [], sources: [] });
    await expect(stuck).resolves.toEqual({ error: 'timeout' });
  });

  it('a worker that crashes fails its tile and is replaced, so the scan does not sit at 0 tiles', async () => {
    const { pool, made } = setup(1);
    const p = pool(tile, opts);
    await Promise.resolve();
    made[0].emit('error', new Error('out of memory'));
    await expect(p).resolves.toEqual({ error: 'worker-failed' });
    const q = pool(tile, opts);
    await Promise.resolve();
    expect(made).toHaveLength(2);
    made[1].answer({ candidates: [], sources: [] });
    await expect(q).resolves.toEqual({ candidates: [], sources: [] });
  });

  it('a worker that exits between tiles is replaced', async () => {
    const { pool, made } = setup(1);
    made[0].emit('exit', 1);
    const p = pool(tile, opts);
    await Promise.resolve();
    expect(made).toHaveLength(2);
    made[1].answer({ candidates: [], sources: [] });
    await expect(p).resolves.toEqual({ candidates: [], sources: [] });
  });

  it('close stops every worker', async () => {
    const { pool, made } = setup(2);
    await pool.close();
    expect(made.every((w) => w.terminated)).toBe(true);
  });
});
