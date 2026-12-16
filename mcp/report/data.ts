// The data the report page draws, for one scan. Summaries carry no latitude or longitude: positions are
// fractions of the area. Coordinates travel separately and only when the page is served.
import { areaKm2 } from '../../src/hunt/tiles.js';
import type { ScoreComponents } from '../../src/scan/score.js';
import { fmtKm2 } from '../report.js';
import { kindOf, type CandidateKind } from '../../src/scan/kinds.js';
import { titleFor } from '../../src/scan/altText.js';
import type { Job, JobCandidate } from '../jobs.js';
import { STRONG_SCORE } from '../live/snapshot.js';
import type { PointPatch } from '../lidarPoints.js';
import { pickId } from '../pickId.js';
import type { SurveyFacts } from './surveyData.js';
import { classFor, criteriaFor, smallParts, type Alternative, type Criterion, type Klss, type KlssClass } from '../klss.js';

/**
 * The ground heights of a pick's whole window, for the 3D surface: every 1 m cell, sampled down by whole
 * cells only when the window is over SURFACE_MAX_CELLS a side. Packed like the points, so it sits in the page.
 */
export interface HeightPatch {
  /** Cells across (west to east) and down (north to south). */
  w: number;
  h: number;
  /** Metres per cell. */
  cellM: number;
  /** The highest cell above the lowest, metres. */
  riseM: number;
  /** Base64 of Uint16 heights above the lowest cell, in centimetres, row by row from the north-west. */
  z: string;
}

export type DecisionKind = 'keep' | 'unsure' | 'reject';

/** Why a pick was rejected: key, then the label shown. */
export const REJECT_REASONS: { key: string; label: string }[] = [
  { key: 'pond', label: 'Pond dam or spoil' },
  { key: 'pad', label: 'Pad or building' },
  { key: 'road', label: 'Road cut or fill' },
  { key: 'natural', label: 'Natural knoll or terrace' },
  { key: 'tree', label: 'Tree throw or brush pile' },
  { key: 'pit', label: 'Pit or quarry' },
  { key: 'fence', label: 'Fence or field edge' },
  { key: 'artifact', label: 'Lidar artifact' },
  { key: 'other', label: 'Other' },
];

/** kla is the pick's KLSS number and cls its class; sr is its rank within its own scan, on a survey's picks. */
/** `kind` is what the pick is; `title` names a pick that is not a plain rise (a platform, ridge, ring or group). */
export interface PickSummary { id: string; rank: number; score: number; d: number; h: number; alt: string; kind: CandidateKind; title?: string; fx: number; fy: number; area?: number; decision?: DecisionKind; reason?: string; cls?: KlssClass; kla?: string; sr?: number }

export interface PickDetail { id: string; evidence: string[]; parts?: ScoreComponents; ringFrac?: number; panels?: { hillshade: string; open: string; contours: string }; aerial?: string; surface?: HeightPatch; points?: Omit<PointPatch, 'dataset'> & { dataset?: string }; note?: string; coords?: [number, number]; pending?: ('points' | 'aerial')[]; criteria?: Criterion[]; alts?: Alternative[] }

export interface ReportFacts { name: string; date: string; tiles: number; read: number; failed: number; engine: string; minScore: number; km2: string; possibilities: number; strong: number; top: number; tooLarge: number; klss?: string }

/** Decisions over the picks still in the scan. */
export interface DecisionCounts { reviewed: number; keep: number; unsure: number; reject: number }

/** A scan's facts, or a survey's with its review count and one line per area. */
export interface ReportData { kind: 'scan' | 'survey'; id: string; facts: ReportFacts | SurveyFacts; overview: string; overviewAerial?: string; aspect: number; picks: PickSummary[]; details: Record<string, PickDetail>; reasons: { key: string; label: string }[]; coordinates: boolean; written: string; counts?: DecisionCounts }

/** A pick's kind, and its title when it is not a plain rise or large rise. */
export function kindFields(c: { alt: string; kind?: CandidateKind }): { kind: CandidateKind; title?: string } {
  const kind = kindOf(c);
  return kind === 'mound' || kind === 'large' ? { kind } : { kind, title: titleFor(c.alt, kind) };
}

export function summarise(job: Job, cands: JobCandidate[], decisions?: Record<string, { decision: DecisionKind; reason?: string }>): PickSummary[] {
  const a = job.area;
  return cands.map((c) => {
    const id = pickId(job.id, c);
    const s: PickSummary = {
      id, rank: c.rank, score: c.score, d: Math.round(c.diameter_m), h: Math.round(c.height_m * 10) / 10, alt: c.alt, ...kindFields(c),
      fx: (c.lng - a.west) / (a.east - a.west), fy: (a.north - c.lat) / (a.north - a.south),
      cls: classOf(c),
    };
    const d = decisions?.[id];
    if (d) {
      s.decision = d.decision;
      if (d.reason !== undefined) s.reason = d.reason;
    }
    return s;
  });
}

export function factsFor(job: Job, cands: JobCandidate[]): ReportFacts {
  const a = job.area;
  const km2 = areaKm2([[a.west, a.south], [a.east, a.south], [a.east, a.north], [a.west, a.north]]);
  return {
    name: job.name, date: job.created.slice(0, 10), tiles: job.tiles, read: job.done.length, failed: job.failed.length,
    engine: job.engine, minScore: job.minScore, km2: fmtKm2(km2), possibilities: cands.length,
    strong: cands.filter((c) => c.score >= STRONG_SCORE).length,
    top: cands.reduce((m, c) => Math.max(m, c.score), 0),
    tooLarge: cands.filter((c) => !smallParts(c.components)).length,
  };
}

/** A pick's KLSS class, from its score and the criteria its score parts pass. */
export const classOf = (c: Pick<JobCandidate, 'score' | 'components' | 'height_m'>): KlssClass => classFor(c.score, criteriaFor(c.components, c.height_m));

/**
 * Puts the KLSS numbers on a report's data: the scan's or survey's number on its facts and every pick's KLA number.
 * A survey's picks take their own scan's number and their rank in it (sr), through jobOf.
 */
export function designate(data: ReportData, klss: Klss, jobOf?: (pickId: string) => string | undefined): ReportData {
  const no = data.kind === 'survey' ? klss.survey(data.id) : klss.scan(data.id);
  if (no) data.facts.klss = no;
  for (const p of data.picks) {
    const job = data.kind === 'survey' ? jobOf?.(p.id) : data.id;
    const kla = job ? klss.pick(job, p.sr ?? p.rank) : '';
    if (kla) p.kla = kla;
  }
  return data;
}
