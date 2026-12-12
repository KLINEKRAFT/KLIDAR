import type { Candidate } from '../state/store';
import { toCandidates } from './candidates';
import type { ScanCandidate, ScanStep } from './pipeline';
export { toCandidates } from './candidates';
import type { Detail, Section } from './detail';
import type { ViewParams } from './terrainViews';

/** A computed terrain view, ready for a canvas: RGBA rows from the north, with lng/lat corners TL, TR, BR, BL. */
export interface RenderedView { rgba: Uint8ClampedArray; w: number; h: number; corners: [number, number][] }
export type RenderResult = { data: RenderedView } | { error: string };

/** A known site as the scan needs it. */
export interface KnownLatLng { id: string; lat: number; lng: number; radiusM: number }

export interface ScanView { bounds: [number, number, number, number]; /** Lowest score kept (Settings, scan sensitivity). */ minScore?: number }

export interface ScanJob {
  /** Resolves with candidates; rejects with an Error carrying `code` on failure. */
  done: Promise<Candidate[]>;
  /** Stops the work. `done` then rejects with an AbortError. */
  cancel(): void;
  onStep(cb: (s: ScanStep, pct: number) => void): void;
  /** Elevation projects the finished scan read. */
  sources?(): string[];
}

export type WorkerIn =
  | { type: 'scan'; scanId: number; bounds: [number, number, number, number]; known: KnownLatLng[]; minScore?: number }
  | { type: 'detail'; reqId: number; lat: number; lng: number; outline: [number, number][]; diameterM: number }
  | { type: 'render'; reqId: number; bounds: [number, number, number, number]; params: ViewParams; detail?: boolean }
  | { type: 'profile'; reqId: number; a: [number, number]; b: [number, number] };
export type WorkerOut =
  | { type: 'step'; scanId: number; step: ScanStep; pct: number }
  | { type: 'detail'; reqId: number; detail: Detail | null }
  | { type: 'render'; reqId: number; data?: RenderedView; error?: string }
  | { type: 'profile'; reqId: number; section?: Section; error?: string }
  | { type: 'done'; scanId: number; candidates: ScanCandidate[]; zone: number; sources?: string[] }
  | { type: 'error'; scanId: number; code: string; message: string };

const makeWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

/** Run a scan of the view in a background worker. */
/** The worker of the last finished scan; it keeps that scan's grid for candidate detail. */
let live: Worker | null = null;
let nextReq = 1;
let nextScan = 1;
/** The scan in flight. A worker runs one scan at a time, so starting another ends this one. */
let running: { end(): void } | null = null;
const pending = new Map<number, (d: Detail | null) => void>();
const renders = new Map<number, (r: RenderResult) => void>();
const profiles = new Map<number, (r: ProfileResult) => void>();
export type ProfileResult = { data: Section } | { error: string };
/** A worker for computed views when no scan has run yet. */
let viewWorker: Worker | null = null;

/** Replies any of our workers can send outside a scan. */
function reply(m: WorkerOut): boolean {
  if (m.type === 'detail') { pending.get(m.reqId)?.(m.detail); pending.delete(m.reqId); return true; }
  if (m.type === 'profile') { profiles.get(m.reqId)?.(m.section ? { data: m.section } : { error: m.error ?? 'read-failed' }); profiles.delete(m.reqId); return true; }
  if (m.type === 'render') { renders.get(m.reqId)?.(m.data ? { data: m.data } : { error: m.error ?? 'read-failed' }); renders.delete(m.reqId); return true; }
  return false;
}

function dropViewWorker(): void {
  viewWorker?.terminate();
  viewWorker = null;
}

/**
 * Compute a terrain view (relief, sky view, custom hillshade) over the view's
 * 1 m window in a worker: the last scan's, so it reuses the scan's grid, or a
 * view worker of its own. Never rejects.
 */
export function requestRender(bounds: [number, number, number, number], params: ViewParams, create: () => Worker = makeWorker, opts: { detail?: boolean } = {}): Promise<RenderResult> {
  const w = anyWorker(create);
  const reqId = nextReq++;
  return new Promise((resolve) => {
    renders.set(reqId, resolve);
    w!.postMessage({ type: 'render', reqId, bounds, params, ...(opts.detail ? { detail: true } : {}) } satisfies WorkerIn);
  });
}

/** The last scan's worker, or a view worker of our own when no scan has run. */
function anyWorker(create: () => Worker): Worker {
  if (live) return live;
  if (!viewWorker) {
    viewWorker = create();
    viewWorker.onmessage = (e: MessageEvent<WorkerOut>) => { reply(e.data); };
    viewWorker.onerror = () => {
      renders.forEach((r) => r({ error: 'read-failed' })); renders.clear();
      profiles.forEach((r) => r({ error: 'read-failed' })); profiles.clear();
      dropViewWorker();
    };
  }
  return viewWorker;
}

/**
 * Elevation every metre along a line between two [lng, lat] points, read from the
 * last scan's grid when it covers the line, otherwise from the 1 m lidar. Never rejects.
 */
export function requestProfile(a: [number, number], b: [number, number], create: () => Worker = makeWorker): Promise<ProfileResult> {
  const w = anyWorker(create);
  const reqId = nextReq++;
  return new Promise((resolve) => {
    profiles.set(reqId, resolve);
    w.postMessage({ type: 'profile', reqId, a, b } satisfies WorkerIn);
  });
}

/** Forget the last scan's grid (Settings, Clear cache). */
export const releaseScanGrid = (): void => dropLive();

function dropLive(): void {
  running?.end();
  running = null;
  live?.terminate();
  live = null;
  pending.forEach((resolve) => resolve(null));
  pending.clear();
  renders.forEach((resolve) => resolve({ error: 'cancelled' }));
  renders.clear();
  profiles.forEach((resolve) => resolve({ error: 'cancelled' }));
  profiles.clear();
  dropViewWorker();
}

/** Ask the last scan's worker for a candidate's sun tiles and cross-sections. Null when there is no grid. */
export function requestDetail(c: Pick<Candidate, 'lat' | 'lng' | 'outline' | 'diameterM'>): Promise<Detail | null> {
  if (!live) return Promise.resolve(null);
  const reqId = nextReq++;
  return new Promise((resolve) => {
    pending.set(reqId, resolve);
    live!.postMessage({ type: 'detail', reqId, lat: c.lat, lng: c.lng, outline: c.outline, diameterM: c.diameterM } satisfies WorkerIn);
  });
}

/** Answer every waiting request from a worker that is going away. */
function failWaiting(code: string): void {
  pending.forEach((resolve) => resolve(null));
  pending.clear();
  renders.forEach((resolve) => resolve({ error: code }));
  renders.clear();
  profiles.forEach((resolve) => resolve({ error: code }));
  profiles.clear();
}

/**
 * Run a scan of the view. It runs in the worker that already drew the computed
 * view, so lidar it has read for this spot is not downloaded again.
 */
export function startScan(view: ScanView, known: KnownLatLng[] = [], create: () => Worker = makeWorker): ScanJob {
  // Only one scan at a time: the one before this stops, and its late answers are told apart by id.
  running?.end();
  const scanId = nextScan++;
  const w = live ?? viewWorker ?? create();
  // While it scans, the worker still answers view and profile requests; its old scan grid is gone.
  live = null;
  viewWorker = w;
  pending.forEach((resolve) => resolve(null));
  pending.clear();
  let stepCb: (s: ScanStep, pct: number) => void = () => {};
  let settled = false;
  let used: string[] = [];
  let rejectFn: (e: unknown) => void = () => {};
  const aborted = () => Object.assign(new Error('Scan cancelled'), { name: 'AbortError', code: 'aborted' });
  const me = {
    end() {
      if (settled) return;
      settled = true;
      rejectFn(aborted());
    },
  };
  running = me;
  const finish = () => { settled = true; if (running === me) running = null; };
  const lose = (code: string) => {
    w.terminate();
    if (viewWorker === w) viewWorker = null;
    if (live === w) live = null;
    failWaiting(code);
  };
  const done = new Promise<Candidate[]>((resolve, reject) => {
    rejectFn = reject;
    w.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'detail' || m.type === 'render' || m.type === 'profile') { reply(m); return; }
      if (settled || m.scanId !== scanId) return;
      if (m.type === 'step') stepCb(m.step, m.pct);
      else if (m.type === 'done') { finish(); live = w; viewWorker = null; used = m.sources ?? []; resolve(toCandidates(m.candidates, m.zone)); }
      // A failed scan leaves the worker usable for views; only the scan is over.
      else { finish(); reject(Object.assign(new Error(m.message), { code: m.code })); }
    };
    w.onerror = () => {
      const was = settled;
      finish();
      lose('read-failed');
      if (!was) reject(Object.assign(new Error('Scan failed'), { code: 'read-failed' }));
    };
  });
  w.postMessage({ type: 'scan', scanId, bounds: view.bounds, known, minScore: view.minScore } satisfies WorkerIn);
  return {
    done,
    cancel() {
      if (settled) return;
      finish();
      lose('cancelled');
      rejectFn(aborted());
    },
    onStep(cb) { stepCb = cb; },
    sources: () => used,
  };
}
