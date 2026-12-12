// A fixed set of scan worker threads behind the TileRunner shape the job manager expects.
import { Worker } from 'node:worker_threads';
import type { TileOutcome, TileRunner } from './jobs.js';

export function workerPool(script: URL, size: number): TileRunner & { close(): Promise<void> } {
  const idle: Worker[] = [];
  const waiting: ((w: Worker) => void)[] = [];
  const pending = new Map<number, (o: TileOutcome) => void>();
  const all: Worker[] = [];
  let next = 0;
  const spawn = () => {
    const w = new Worker(script);
    w.on('message', (m: { id: number; out: TileOutcome }) => { pending.get(m.id)?.(m.out); pending.delete(m.id); });
    w.on('error', (e: Error) => console.error('klidar scan worker:', e.message));
    all.push(w);
    idle.push(w);
  };
  for (let i = 0; i < size; i++) spawn();
  const release = (w: Worker) => { const q = waiting.shift(); if (q) q(w); else idle.push(w); };

  const run = (async (tile, opts) => {
    const w = idle.pop() ?? await new Promise<Worker>((r) => waiting.push(r));
    const id = next++;
    try {
      return await new Promise<TileOutcome>((resolve) => { pending.set(id, resolve); w.postMessage({ id, tile, opts }); });
    } finally { release(w); }
  }) as TileRunner & { close(): Promise<void> };
  run.close = async () => { await Promise.all(all.map((w) => w.terminate())); };
  return run;
}
