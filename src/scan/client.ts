import type { Candidate } from '../state/store';
import { fromUtm } from '../geo/utm';
import type { ScanCandidate, ScanStep } from './pipeline';
import type { Detail } from './detail';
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
  | { type: 'scan'; bounds: [number, number, number, number]; known: KnownLatLng[]; minScore?: number }
  | { type: 'detail'; reqId: number; lat: number; lng: number; outline: [number, number][]; diameterM: number }
  | { type: 'render'; reqId: number; bounds: [number, number, number, number]; params: ViewParams };
export type WorkerOut =
  | { type: 'step'; step: ScanStep; pct: number }
  | { type: 'detail'; reqId: number; detail: Detail | null }
  | { type: 'render'; reqId: number; data?: RenderedView; error?: string }
  | { type: 'done'; candidates: ScanCandidate[]; zone: number; sources?: string[] }
  | { type: 'error'; code: string; message: string };

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Number scan results C-01, C-02... and convert UTM to lng/lat. */
export function toCandidates(sc: ScanCandidate[], zone: number): Candidate[] {
  return sc.map((c, i) => {
    const [lng, lat] = fromUtm(c.x, c.y, zone);
    return {
      id: `C-${String(i + 1).padStart(2, '0')}`,
      score: c.score,
      title: 'Possible mound',
      diameterM: Math.round(c.diameterM),
      riseM: r1(c.heightM),
      alt: c.alt,
      lng,
      lat,
      outline: c.outline.map(([x, y]) => fromUtm(x, y, zone)),
      evidence: c.evidence,
      recorded: c.recorded,
      components: c.components,
    };
  });
}

const makeWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

/** Run a scan of the view in a background worker. */
/** The worker of the last finished scan; it keeps that scan's grid for candidate detail. */
let live: Worker | null = null;
let nextReq = 1;
const pending = new Map<number, (d: Detail | null) => void>();
const renders = new Map<number, (r: RenderResult) => void>();
/** A worker for computed views when no scan has run yet. */
let viewWorker: Worker | null = null;

/** Replies any of our workers can send outside a scan. */
function reply(m: WorkerOut): boolean {
  if (m.type === 'detail') { pending.get(m.reqId)?.(m.detail); pending.delete(m.reqId); return true; }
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
export function requestRender(bounds: [number, number, number, number], params: ViewParams, create: () => Worker = makeWorker): Promise<RenderResult> {
  let w = live;
  if (!w) {
    if (!viewWorker) {
      viewWorker = create();
      viewWorker.onmessage = (e: MessageEvent<WorkerOut>) => { reply(e.data); };
      viewWorker.onerror = () => { renders.forEach((r) => r({ error: 'read-failed' })); renders.clear(); dropViewWorker(); };
    }
    w = viewWorker;
  }
  const reqId = nextReq++;
  return new Promise((resolve) => {
    renders.set(reqId, resolve);
    w!.postMessage({ type: 'render', reqId, bounds, params } satisfies WorkerIn);
  });
}

/** Forget the last scan's grid (Settings, Clear cache). */
export const releaseScanGrid = (): void => dropLive();

function dropLive(): void {
  live?.terminate();
  live = null;
  pending.forEach((resolve) => resolve(null));
  pending.clear();
  renders.forEach((resolve) => resolve({ error: 'cancelled' }));
  renders.clear();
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

export function startScan(view: ScanView, known: KnownLatLng[] = [], create: () => Worker = makeWorker): ScanJob {
  dropLive();
  const w = create();
  let stepCb: (s: ScanStep, pct: number) => void = () => {};
  let settled = false;
  let used: string[] = [];
  let rejectFn: (e: unknown) => void = () => {};
  const done = new Promise<Candidate[]>((resolve, reject) => {
    rejectFn = reject;
    w.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'step') stepCb(m.step, m.pct);
      else if (m.type === 'detail' || m.type === 'render') reply(m);
      else if (m.type === 'done') { settled = true; live = w; used = m.sources ?? []; resolve(toCandidates(m.candidates, m.zone)); }
      else { settled = true; w.terminate(); reject(Object.assign(new Error(m.message), { code: m.code })); }
    };
    w.onerror = () => { settled = true; w.terminate(); reject(Object.assign(new Error('Scan failed'), { code: 'read-failed' })); };
  });
  w.postMessage({ type: 'scan', bounds: view.bounds, known, minScore: view.minScore } satisfies WorkerIn);
  return {
    done,
    cancel() {
      if (settled) return;
      settled = true;
      w.terminate();
      rejectFn(Object.assign(new Error('Scan cancelled'), { name: 'AbortError', code: 'aborted' }));
    },
    onStep(cb) { stepCb = cb; },
    sources: () => used,
  };
}
