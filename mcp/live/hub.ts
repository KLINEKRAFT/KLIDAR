// Turns tile events from the scan into the small updates each open page is sent.
// A page holds only what the snapshot and these events carry, all in projected page units.
import type { JobManager, TileEvent } from '../jobs.js';
import type { SurveyManager } from '../surveys.js';
import {
  areaOf, buildProgress, buildSnapshot, liveCandidate, projectionFor,
  type LiveCandidate, type LiveProgress, type LiveSnapshot, type LiveTarget, type Projection, type TileState,
} from './snapshot.js';

export type LiveEvent =
  | { type: 'snapshot'; data: LiveSnapshot }
  | { type: 'tile'; data: { area: number; idx: number; state: TileState; candidates: LiveCandidate[] } }
  | { type: 'progress'; data: LiveProgress };

interface Subscription {
  target: LiveTarget;
  send: (e: LiveEvent) => void;
  /** The jobs the last snapshot covered. A job outside it is one the page has not been told about. */
  covered: Set<string>;
  /** Projection for the target; dropped with each snapshot and worked out again when next needed. */
  proj: Projection | null;
  /** A check for newly started survey areas is already queued. */
  checking: boolean;
}

export class LiveHub {
  private subs = new Set<Subscription>();

  /**
   * The listeners are registered here, once. The hub is made on the first open_live_view, so scans may already be
   * running and events before then are never seen. Nothing is lost by that: a page's first snapshot reads the current
   * state, tiles in flight included, and an event from a job outside the jobs that snapshot covered sends a fresh one.
   */
  constructor(private readonly jobs: JobManager, private readonly surveys: SurveyManager) {
    jobs.onTile((e) => this.onTile(e));
    jobs.onStop((id) => this.onStop(id));
  }

  /** Send the page a snapshot now and its updates from then on. Returns the way to stop. */
  subscribe(t: LiveTarget, send: (e: LiveEvent) => void): () => void {
    const sub: Subscription = { target: t, send, covered: new Set(), proj: null, checking: false };
    this.subs.add(sub);
    this.snapshot(sub);
    return () => { this.subs.delete(sub); };
  }

  clients(): number { return this.subs.size; }

  private deliver(sub: Subscription, e: LiveEvent): void {
    try { sub.send(e); } catch (err) { console.error('live page send failed:', err instanceof Error ? err.message : err); }
  }

  private coveredBy(t: LiveTarget): Set<string> {
    if (t.kind === 'job') return new Set([t.id]);
    return new Set((this.surveys.get(t.id)?.areas ?? []).flatMap((a) => (a.jobId ? [a.jobId] : [])));
  }

  /** Send everything again. The jobs and projection are taken from the same moment as the snapshot. */
  private snapshot(sub: Subscription): void {
    sub.proj = null;
    let snap: LiveSnapshot | null = null;
    try { snap = buildSnapshot(sub.target, this.jobs, this.surveys); }
    catch (err) { console.error('live snapshot failed:', err instanceof Error ? err.message : err); }
    sub.covered = this.coveredBy(sub.target);
    if (snap) this.deliver(sub, { type: 'snapshot', data: snap });
  }

  /** The survey area a job belongs to for this page, or -1 when the page is not about that job. */
  private areaFor(sub: Subscription, job: string): number {
    if (sub.target.kind === 'job') return sub.target.id === job ? 0 : -1;
    return areaOf(sub.target, job, this.surveys);
  }

  /** A survey hands an area its job id only after the job has started, so a first start event is not yet known to belong to it. Look again once the survey has caught up. */
  private checkLater(sub: Subscription): void {
    if (sub.checking) return;
    sub.checking = true;
    queueMicrotask(() => {
      sub.checking = false;
      if (!this.subs.has(sub)) return;
      for (const id of this.coveredBy(sub.target)) if (!sub.covered.has(id)) { this.snapshot(sub); return; }
    });
  }

  /** Progress for a target, built once however many pages are open on it; for the length of one event. */
  private progressCache(): (t: LiveTarget) => LiveProgress {
    const made = new Map<string, LiveProgress>();
    return (t) => {
      const key = `${t.kind}:${t.id}`;
      let p = made.get(key);
      if (!p) { p = buildProgress(t, this.jobs, this.surveys); made.set(key, p); }
      return p;
    };
  }

  private onTile(e: TileEvent): void {
    const progressFor = this.progressCache();
    for (const sub of [...this.subs]) {
      if (!this.subs.has(sub)) continue;
      try {
        const area = this.areaFor(sub, e.job);
        if (area < 0) {
          if (sub.target.kind === 'survey' && !sub.covered.has(e.job)) this.checkLater(sub);
          continue;
        }
        // A job the page was never told about: tell it everything rather than one tile of it.
        if (!sub.covered.has(e.job)) { this.snapshot(sub); continue; }
        if (e.kind === 'start') {
          this.deliver(sub, { type: 'tile', data: { area, idx: e.idx, state: 'scanning', candidates: [] } });
          continue;
        }
        // A finished tile is only "done" with its image saved; the page is never given a tile image that is not there.
        const state: TileState = e.result === 'done' ? (this.jobs.hasOverview(e.job, e.idx) ? 'done' : 'no-lidar') : e.result;
        const proj = (sub.proj ??= projectionFor(sub.target, this.jobs, this.surveys));
        const candidates = e.candidates.map((c) => liveCandidate(area, { ...c, tile: e.idx }, proj));
        this.deliver(sub, { type: 'tile', data: { area, idx: e.idx, state, candidates } });
        this.deliver(sub, { type: 'progress', data: progressFor(sub.target) });
      } catch (err) {
        console.error('live update failed:', err instanceof Error ? err.message : err);
      }
    }
  }

  private onStop(job: string): void {
    const progressFor = this.progressCache();
    for (const sub of [...this.subs]) {
      if (!this.subs.has(sub)) continue;
      try {
        if (this.areaFor(sub, job) < 0) continue;
        this.deliver(sub, { type: 'progress', data: progressFor(sub.target) });
      } catch (err) {
        console.error('live update failed:', err instanceof Error ? err.message : err);
      }
    }
  }
}
