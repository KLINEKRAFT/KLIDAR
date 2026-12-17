// A review file for a scan or a survey: everything needed to judge how the scanner did, and nothing
// that says where. No coordinates, outlines, area boxes, lidar project names or road and well names.
import { areaKm2 } from '../src/hunt/tiles.js';
import type { ScoreComponents } from '../src/scan/score.js';
import type { CandidateKind } from '../src/scan/kinds.js';
import type { Setting } from '../src/scan/setting.js';
import type { Job, JobCandidate, JobManager } from './jobs.js';
import type { Survey, SurveyManager } from './surveys.js';
import type { DecisionKind } from './report/data.js';
import { isReasonKey, type Decision } from './decisions.js';
import { pickId } from './pickId.js';

export const REVIEW_NOTE = 'Private. Possibilities only, picked by shape from lidar; none is a known or recorded site. This file holds no coordinates, but keep it private all the same and share it only on purpose.';

/** Take the road or well name off an evidence line; the distance stays. */
export function scrubEvidence(line: string): string {
  if (/^Mapped road \d+ m away/.test(line)) return line.replace(/\s*\(.*\)\s*$/, '');
  if (/^State well record \d+ m away/.test(line)) return line.replace(/:.*$/, '');
  return line;
}

export interface ReviewCandidate {
  rank: number; score: number; diameter_m: number; height_m: number; alt: string;
  /** What kind of possibility it is; absent on a scan saved before kinds existed. */
  kind?: CandidateKind;
  evidence: string[]; components?: ScoreComponents;
  /** Wells and mine ground around the rise: counts and gaps only, never a place. Absent on scans before 0.12.3's training labels. */
  setting?: Setting;
  /** The decision saved in the report, if any. */
  decision?: DecisionKind;
  /** A reject reason: one of the fixed keys always; free text only in the file that keeps names. */
  reason?: string;
  /** The free-text note, only in the file that keeps names. */
  note?: string;
}

/** What a review takes besides the scan: its saved decisions and whether names (and free text) are kept. */
export interface ReviewOpts { decisions?: Record<string, Decision>; includeNames?: boolean }

export interface JobReview {
  note: string;
  name: string;
  engine: string;
  min_score: number;
  state: string;
  created: string;
  finished?: string;
  seconds?: number;
  area_km2: number;
  tiles: number;
  tiles_read: number;
  tiles_no_lidar: number;
  tiles_failed: string[];
  skipped: Record<string, number>;
  candidates: ReviewCandidate[];
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** One scan, with the name given by the caller (the job's own name and id can give a place away). */
export function jobReview(job: Job, cands: JobCandidate[], name: string, o: ReviewOpts = {}): JobReview {
  const a = job.area;
  const ring = job.ring ?? [[a.west, a.south], [a.east, a.south], [a.east, a.north], [a.west, a.north]] as [number, number][];
  return {
    note: REVIEW_NOTE,
    name,
    engine: job.engine,
    min_score: job.minScore,
    state: job.state,
    created: job.created,
    ...(job.finished ? { finished: job.finished, seconds: Math.max(0, Math.round((Date.parse(job.finished) - Date.parse(job.created)) / 1000)) } : {}),
    area_km2: round(areaKm2(ring), 3),
    tiles: job.tiles,
    tiles_read: job.done.length,
    tiles_no_lidar: job.noLidar ?? 0,
    tiles_failed: job.failed.map((f) => f.error),
    skipped: job.skipped ?? {},
    candidates: cands.map((c) => {
      const r: ReviewCandidate = {
        rank: c.rank, score: c.score, diameter_m: round(c.diameter_m, 1), height_m: round(c.height_m, 2), alt: c.alt, ...(c.kind ? { kind: c.kind } : {}),
        evidence: c.evidence.map(scrubEvidence), ...(c.components ? { components: c.components } : {}),
        ...(c.setting ? { setting: c.setting } : {}),
      };
      const d = o.decisions?.[pickId(job.id, c)];
      if (d) {
        r.decision = d.decision;
        // Free text can name a place or a person, so it stays out of the file without names.
        if (d.reason && (isReasonKey(d.reason) || o.includeNames)) r.reason = d.reason;
        if (d.note && o.includeNames) r.note = d.note;
      }
      return r;
    }),
  };
}

export interface SurveyReview {
  note: string;
  name: string;
  state: string;
  min_score: number;
  created: string;
  finished?: string;
  seconds?: number;
  counts: { areas: number; done: number; failed: number; no_lidar: number; stopped: number; not_started: number; tiles: number; tiles_read: number; candidates: number };
  skipped: Record<string, number>;
  areas: (JobReview | { name: string; state: string; error?: string })[];
}

/** decisions gives the saved decisions of one area's scan (each area keeps its own). */
export function surveyReview(s: Survey, jobs: JobManager, surveys: SurveyManager, includeNames: boolean, decisions?: (jobId: string) => Record<string, Decision>): SurveyReview {
  const c = surveys.counts(s.id);
  return {
    note: REVIEW_NOTE,
    name: includeNames ? s.name : 'Survey',
    state: s.state === 'cancelled' ? 'stopped' : s.state,
    min_score: s.minScore,
    created: s.created,
    ...(s.finished ? { finished: s.finished, seconds: Math.max(0, Math.round((Date.parse(s.finished) - Date.parse(s.created)) / 1000)) } : {}),
    counts: { areas: c.areas, done: c.done, failed: c.failed, no_lidar: c.noLidar, stopped: c.stopped, not_started: c.waiting + c.running, tiles: c.tiles, tiles_read: c.tilesRead, candidates: c.candidates },
    skipped: c.skipped,
    areas: s.areas.map((a, i) => {
      const name = includeNames ? a.name : `Area ${i + 1}`;
      const j = a.jobId ? jobs.get(a.jobId) : undefined;
      if (!j) return { name, state: surveys.status(a), ...(a.error ? { error: a.error } : {}) };
      return jobReview(j, jobs.candidates(j.id), name, { includeNames, ...(decisions ? { decisions: decisions(j.id) } : {}) });
    }),
  };
}
