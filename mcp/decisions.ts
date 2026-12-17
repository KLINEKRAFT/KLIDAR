// Keep / Not sure / Reject decisions per pick, saved as decisions.json in the scan's folder.
import { readFileSync, writeFileSync, renameSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { JobManager, Result } from './jobs.js';
import type { DecisionCounts, DecisionKind } from './report/data.js';

export const REASONS: readonly { key: string; label: string }[] = [
  { key: 'pond', label: 'Pond dam or spoil' },
  { key: 'pad', label: 'Pad or building' },
  { key: 'well', label: 'Well pad or tank site' },
  { key: 'mine', label: 'Mine waste' },
  { key: 'road', label: 'Road cut or fill' },
  { key: 'natural', label: 'Natural knoll or terrace' },
  { key: 'tree', label: 'Tree throw or brush pile' },
  { key: 'pit', label: 'Pit or quarry' },
  { key: 'fence', label: 'Fence or field edge' },
  { key: 'artifact', label: 'Lidar artifact' },
  { key: 'other', label: 'Other' },
];

export interface Decision { decision: DecisionKind; reason?: string; note?: string; at: string }

const FILE = 'decisions.json';
const MAX_REASON = 80;
const MAX_NOTE = 500;
const KINDS: readonly string[] = ['keep', 'unsure', 'reject'];

export class DecisionStore {
  constructor(private jobs: Pick<JobManager, 'folder' | 'get'>, private now: () => Date = () => new Date()) {}

  private path(jobId: string): string { return join(this.jobs.folder(jobId), FILE); }

  /** Every saved decision for a scan, keyed by pick id. A missing or damaged file reads as empty. */
  all(jobId: string): Record<string, Decision> {
    if (!this.jobs.get(jobId)) return {};
    try {
      const raw = JSON.parse(readFileSync(this.path(jobId), 'utf8'));
      const picks = raw && typeof raw === 'object' ? raw.picks : null;
      if (!picks || typeof picks !== 'object' || Array.isArray(picks)) return {};
      const out: Record<string, Decision> = {};
      for (const [k, v] of Object.entries(picks as Record<string, Decision>)) {
        if (v && typeof v === 'object' && KINDS.includes(v.decision)) out[k] = v;
      }
      return out;
    } catch { return {}; }
  }

  set(jobId: string, pick: string, d: { decision: DecisionKind; reason?: string; note?: string } | null): Result<true> {
    if (!this.jobs.get(jobId)) return { error: 'No such scan.' };
    const picks = this.all(jobId);
    if (d === null) delete picks[pick];
    else {
      if (!KINDS.includes(d.decision)) return { error: 'Unknown decision.' };
      const e: Decision = { decision: d.decision, at: this.now().toISOString() };
      const reason = typeof d.reason === 'string' ? d.reason.trim().slice(0, MAX_REASON) : '';
      if (d.decision === 'reject' && reason) e.reason = reason;
      const note = typeof d.note === 'string' ? d.note.slice(0, MAX_NOTE) : '';
      if (note) e.note = note;
      picks[pick] = e;
    }
    const file = this.path(jobId), tmp = `${file}.${process.pid}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify({ v: 1, picks }));
      renameSync(tmp, file);
    } catch (e) {
      try { if (existsSync(tmp)) rmSync(tmp, { force: true }); } catch { /* nothing more to do */ }
      return { error: `The decision could not be saved: ${e instanceof Error ? e.message : 'unknown error'}` };
    }
    return { data: true };
  }

  /** Tallies over the picks still in the scan; decisions for picks that are gone stay in the file but are not counted. */
  counts(jobId: string, live: readonly string[]): DecisionCounts {
    const all = this.all(jobId);
    const c: DecisionCounts = { reviewed: 0, keep: 0, unsure: 0, reject: 0 };
    for (const id of live) {
      const d = all[id];
      if (!d) continue;
      c.reviewed++;
      c[d.decision]++;
    }
    return c;
  }
}

/** The decision filter the list tools take: one of the three, or 'none' for picks not decided yet. */
export type DecisionFilter = DecisionKind | 'none';
export const DECISION_FILTERS = ['keep', 'unsure', 'reject', 'none'] as const;

/** Whether a pick's decision (or the lack of one) passes the filter; no filter passes everything. */
export function passes(d: Pick<Decision, 'decision'> | undefined, f: DecisionFilter | undefined): boolean {
  if (!f) return true;
  return f === 'none' ? !d : d?.decision === f;
}

const WORD: Record<DecisionKind, string> = { keep: 'kept', unsure: 'not sure', reject: 'rejected' };

/** "decision: kept", "decision: not sure", "decision: rejected (pond dam or spoil)"; empty with no decision. */
export function decisionText(d: Pick<Decision, 'decision' | 'reason'> | undefined): string {
  if (!d) return '';
  const label = d.reason ? (REASONS.find((r) => r.key === d.reason)?.label.toLowerCase() ?? d.reason) : '';
  return `decision: ${WORD[d.decision]}${d.decision === 'reject' && label ? ` (${label})` : ''}`;
}

/** Whether a reason is one of the fixed keys (free text is anything else). */
export const isReasonKey = (r: string): boolean => REASONS.some((x) => x.key === r);
