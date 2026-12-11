import type { Candidate } from '../state/store';
import { fromUtm } from '../geo/utm';
import type { ScanCandidate, ScanStep } from './pipeline';
import type { Detail } from './detail';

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
  | { type: 'detail'; reqId: number; lat: number; lng: number; outline: [number, number][]; diameterM: number };
export type WorkerOut =
  | { type: 'step'; step: ScanStep; pct: number }
  | { type: 'detail'; reqId: number; detail: Detail | null }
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

/** Forget the last scan's grid (Settings, Clear cache). */
export const releaseScanGrid = (): void => dropLive();

function dropLive(): void {
  live?.terminate();
  live = null;
  pending.forEach((resolve) => resolve(null));
  pending.clear();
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
      else if (m.type === 'detail') { pending.get(m.reqId)?.(m.detail); pending.delete(m.reqId); }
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
