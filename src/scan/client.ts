import type { Candidate } from '../state/store';
import { fromUtm } from '../geo/utm';
import type { ScanCandidate, ScanStep } from './pipeline';

/** A known site as the scan needs it. */
export interface KnownLatLng { id: string; lat: number; lng: number; radiusM: number }

export interface ScanView { bounds: [number, number, number, number] }

export interface ScanJob {
  /** Resolves with candidates; rejects with an Error carrying `code` on failure. */
  done: Promise<Candidate[]>;
  /** Stops the work. `done` then rejects with an AbortError. */
  cancel(): void;
  onStep(cb: (s: ScanStep, pct: number) => void): void;
}

export type WorkerIn = { bounds: [number, number, number, number]; known: KnownLatLng[] };
export type WorkerOut =
  | { type: 'step'; step: ScanStep; pct: number }
  | { type: 'done'; candidates: ScanCandidate[]; zone: number }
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
    };
  });
}

const makeWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

/** Run a scan of the view in a background worker. */
export function startScan(view: ScanView, known: KnownLatLng[] = [], create: () => Worker = makeWorker): ScanJob {
  const w = create();
  let stepCb: (s: ScanStep, pct: number) => void = () => {};
  let settled = false;
  let rejectFn: (e: unknown) => void = () => {};
  const done = new Promise<Candidate[]>((resolve, reject) => {
    rejectFn = reject;
    w.onmessage = (e: MessageEvent<WorkerOut>) => {
      const m = e.data;
      if (m.type === 'step') stepCb(m.step, m.pct);
      else if (m.type === 'done') { settled = true; w.terminate(); resolve(toCandidates(m.candidates, m.zone)); }
      else { settled = true; w.terminate(); reject(Object.assign(new Error(m.message), { code: m.code })); }
    };
    w.onerror = () => { settled = true; w.terminate(); reject(Object.assign(new Error('Scan failed'), { code: 'read-failed' })); };
  });
  w.postMessage({ bounds: view.bounds, known } satisfies WorkerIn);
  return {
    done,
    cancel() {
      if (settled) return;
      settled = true;
      w.terminate();
      rejectFn(Object.assign(new Error('Scan cancelled'), { name: 'AbortError', code: 'aborted' }));
    },
    onStep(cb) { stepCb = cb; },
  };
}
