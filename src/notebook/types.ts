export const FIND_STATUSES = ['new', 'promising', 'unsure', 'ruled_out'] as const;
export type FindStatus = (typeof FIND_STATUSES)[number];
export const STATUS_LABEL: Record<FindStatus, string> = { new: 'New', promising: 'Promising', unsure: 'Unsure', ruled_out: 'Ruled out' };

export interface Find {
  id: string;
  seq: number;
  lat: number;
  lng: number;
  outline: [number, number][] | null;
  score: number;
  height_m: number | null;
  diameter_m: number | null;
  evidence: string[] | null;
  alt: string | null;
  status: FindStatus;
  confidence: number | null;
  notes: string | null;
  first_seen: string;
  last_seen: string;
  last_scan_missing: boolean;
}

export interface Sighting { id: string; find_id: string; seen_at: string; score: number; height_m: number | null; diameter_m: number | null; engine_version: string | null }
export interface Snapshot { id: string; find_id: string; path: string; view: string | null; width: number | null; height: number | null; caption: string | null; taken_at: string }
export type SnapshotWithUrl = Snapshot & { url: string };

export const findNumber = (f: Pick<Find, 'seq'>) => `N-${String(f.seq).padStart(2, '0')}`;

/** Toast text for a failed notebook call: offline gets its own plain message. */
export const notebookError = (error: string, fallback: string): string =>
  error === 'offline' ? "Can't reach the notebook right now" : fallback;
