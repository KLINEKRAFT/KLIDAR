import type { Hunt, HuntCandidate, HuntsService } from '../../src/hunt/service';

export const mkHc = (p: Partial<HuntCandidate> = {}): HuntCandidate => ({
  id: 'hc1', hunt_id: 'h1', lat: 35.31, lng: -94.57, outline: [[-94.5701, 35.31], [-94.57, 35.3101], [-94.5699, 35.31]], score: 81,
  height_m: 1.4, diameter_m: 22, evidence: ['Rises 1.4 m'], alt: 'Unknown', components: null, engine_version: '0.3.0', seen: false, ...p,
});

export const mkHunt = (p: Partial<Hunt> = {}): Hunt => ({
  id: 'h1', name: 'Le Flore east', area: { type: 'Polygon', coordinates: [[[-94.6, 35.3], [-94.5, 35.3], [-94.5, 35.4], [-94.6, 35.3]]] },
  area_km2: 412.5, status: 'running', tiles_total: 640, tiles_done: 212, tiles_failed: 1, tiles_no_lidar: 3, min_score: 30,
  engine_version: '0.3.0', created_at: '2026-12-11T10:00:00Z', updated_at: '2026-12-11T11:00:00Z', ...p,
});

export function fakeHunts(over: Partial<HuntsService> = {}, hunts: Hunt[] = [mkHunt()]): HuntsService {
  return {
    list: vi.fn(async () => ({ data: hunts })),
    create: vi.fn(async (name: string) => ({ data: mkHunt({ id: 'new', name }) })),
    candidates: vi.fn(async () => ({ data: [mkHc(), mkHc({ id: 'hc2', score: 66, lat: 35.32, seen: true })] })),
    markSeen: vi.fn(async () => ({ data: null })),
    setPaused: vi.fn(async () => ({ data: null })),
    remove: vi.fn(async () => ({ data: null })),
    work: vi.fn(async () => ({ data: { scanned: 2, idle: true } })),
    ...over,
  };
}
