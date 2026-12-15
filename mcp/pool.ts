// A fixed set of scan worker threads behind the TileRunner shape the job manager expects.
// A tile that takes too long, or a worker that dies, fails that tile and the worker is replaced, so one
// stalled request can never hold a scan at 0 tiles until Claude Desktop is restarted.
import { Worker } from 'node:worker_threads';
import type { TileOutcome, TileRunner } from './jobs.js';

/** The parts of a worker thread the pool uses, so tests can pass a fake. */
export interface WorkerLike {
  on(event: 'message', fn: (m: { id: number; out: TileOutcome }) => void): unknown;
  on(event: 'error', fn: (e: Error) => void): unknown;
  on(event: 'exit', fn: (code: number) => void): unknown;
  postMessage(m: unknown): void;
  terminate(): Promise<number>;
}

/**
 * Longest one tile may take in a worker. A tile usually takes well under a minute; past this a request is
 * waiting on a connection that will not answer. The job manager tries the tile again.
 */
export const TILE_LIMIT_MS = 4 * 60_000;

export interface PoolOptions { tileLimitMs?: number; makeWorker?: (script: URL) => WorkerLike }

export function workerPool(script: URL, size: number, o: PoolOptions = {}): TileRunner & { close(): Promise<void> } {
  const limit = o.tileLimitMs ?? TILE_LIMIT_MS;
  const make = o.makeWorker ?? ((s: URL) => new Worker(s) as unknown as WorkerLike);
  const idle: WorkerLike[] = [];
  const waiting: ((w: WorkerLike) => void)[] = [];
  /** What each busy worker is running: the request id and how to finish it. */
  const busy = new Map<WorkerLike, { id: number; finish: (o: TileOutcome, answered?: boolean) => void }>();
  const all = new Set<WorkerLike>();
  let closed = false;
  let next = 0;

  const hand = (w: WorkerLike) => { const q = waiting.shift(); if (q) q(w); else idle.push(w); };
  /** Drops a worker for good and puts a fresh one in its place. */
  const replace = (w: WorkerLike) => {
    if (!all.delete(w)) return;
    const i = idle.indexOf(w);
    if (i >= 0) idle.splice(i, 1);
    void w.terminate().catch(() => 0);
    if (!closed) hand(spawn());
  };
  const spawn = (): WorkerLike => {
    const w = make(script);
    all.add(w);
    w.on('message', (m) => { const b = busy.get(w); if (b && b.id === m.id) b.finish(m.out); });
    const died = (why: string) => {
      if (!all.has(w)) return;
      console.error(`klidar scan worker: ${why}`);
      busy.get(w)?.finish({ error: 'worker-failed' }, false);
      replace(w);
    };
    w.on('error', (e) => died(e.message));
    w.on('exit', (code) => died(`stopped (${code})`));
    return w;
  };
  for (let i = 0; i < size; i++) idle.push(spawn());

  const run = (async (tile, opts) => {
    const w = idle.pop() ?? await new Promise<WorkerLike>((r) => waiting.push(r));
    const id = next++;
    return new Promise<TileOutcome>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      /** Ends this tile; a worker that answered goes back to work, one that timed out or died does not. */
      const finish = (out: TileOutcome, answered = true) => {
        if (busy.get(w)?.id !== id) return;
        busy.delete(w);
        clearTimeout(timer);
        resolve(out);
        if (answered && all.has(w)) hand(w);
      };
      busy.set(w, { id, finish });
      timer = setTimeout(() => {
        console.error(`klidar scan worker: tile ${tile.idx} took over ${Math.round(limit / 1000)} s; trying it again`);
        finish({ error: 'timeout' }, false);
        replace(w);
      }, limit);
      w.postMessage({ id, tile, opts });
    });
  }) as TileRunner & { close(): Promise<void> };
  run.close = async () => {
    closed = true;
    const ws = [...all];
    all.clear();
    await Promise.all(ws.map((w) => w.terminate().catch(() => 0)));
  };
  return run;
}
