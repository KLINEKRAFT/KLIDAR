// A stable, opaque id for a pick. Decisions are keyed by it, so they stay on the same pick when ranks move.
// It is a hash, so it carries no readable part of the position.
import { createHash } from 'node:crypto';
import type { JobCandidate } from './jobs.js';

export function pickId(jobId: string, c: Pick<JobCandidate, 'tile' | 'lat' | 'lng'>): string {
  return createHash('sha256').update(`${jobId}|${c.tile}|${c.lat.toFixed(6)}|${c.lng.toFixed(6)}`).digest('hex').slice(0, 12);
}
