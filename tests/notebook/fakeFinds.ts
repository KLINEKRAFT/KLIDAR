import type { FindsService } from '../../src/notebook/service';
import type { Find } from '../../src/notebook/types';

export const mkFind = (p: Partial<Find> = {}): Find => ({
  id: 'f1', seq: 1, lat: 35.31, lng: -94.57, outline: null, score: 80, height_m: 1.6, diameter_m: 26, evidence: ['Rises 1.6 m'], alt: 'Unknown',
  status: 'new', confidence: null, notes: null, first_seen: '2026-12-11T10:00:00Z', last_seen: '2026-12-11T10:00:00Z', last_scan_missing: false, ...p,
});

export function fakeFinds(over: Partial<FindsService> = {}, finds: Find[] = []): FindsService {
  let next = finds.length + 1;
  const list = [...finds];
  return {
    list: vi.fn(async () => ({ data: [...list] })),
    sightings: vi.fn(async () => ({ data: [] })),
    save: vi.fn(async (c) => { const f = mkFind({ id: `f${next}`, seq: next++, lat: c.lat, lng: c.lng, score: c.score }); list.push(f); return { data: f }; }),
    addSightings: vi.fn(async () => ({ data: null })),
    update: vi.fn(async () => ({ data: null })),
    markMissing: vi.fn(async () => ({ data: null })),
    remove: vi.fn(async () => ({ data: null })),
    snapshots: vi.fn(async () => ({ data: [] })),
    addSnapshot: vi.fn(async () => ({ data: { id: 's1', find_id: 'f1', path: 'p', view: 'slope', width: 1, height: 1, caption: null, taken_at: '' } })),
    snapshotBytes: vi.fn(async () => ({ data: new Uint8Array([1, 2, 3]) })),
    ...over,
  };
}
