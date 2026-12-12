// A worker thread that scans tiles, so a long hunt keeps every core busy and the server stays responsive.
import { parentPort } from 'node:worker_threads';
import { runTile } from './tileRunner.js';
import type { HuntTile } from '../src/hunt/tiles.js';

interface Job { id: number; tile: HuntTile; opts: { minScore: number; overviewFactor: number } }

parentPort?.on('message', async (m: Job) => {
  try {
    const out = await runTile(m.tile, m.opts);
    const transfer = 'overview' in out && out.overview ? [out.overview.gray.buffer as ArrayBuffer] : [];
    parentPort!.postMessage({ id: m.id, out }, transfer);
  } catch (e) {
    parentPort!.postMessage({ id: m.id, out: { error: e instanceof Error ? e.message : 'failed' } });
  }
});
