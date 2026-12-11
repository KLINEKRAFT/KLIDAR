import type { SupabaseClient } from '@supabase/supabase-js';
import type { Result } from '../data/knownSites';
import { getClient } from '../data/supabase';
import type { ScoreComponents } from '../scan/score';
import { areaKm2, huntTiles, MAX_AREA_KM2, type Ring } from './tiles';

export { MAX_AREA_KM2 } from './tiles';

export type HuntStatus = 'queued' | 'running' | 'paused' | 'done';

export interface Hunt {
  id: string;
  name: string;
  area: { type: 'Polygon'; coordinates: [number, number][][] };
  area_km2: number;
  status: HuntStatus;
  tiles_total: number;
  tiles_done: number;
  tiles_failed: number;
  tiles_no_lidar: number;
  min_score: number;
  engine_version: string | null;
  created_at: string;
  updated_at: string;
}

export interface HuntCandidate {
  id: string;
  hunt_id: string;
  lat: number;
  lng: number;
  outline: [number, number][] | null;
  score: number;
  height_m: number | null;
  diameter_m: number | null;
  evidence: string[] | null;
  alt: string | null;
  components: ScoreComponents | null;
  engine_version: string | null;
  seen: boolean;
}

export interface WorkResult { scanned: number; idle: boolean }

/** Everything the hunt screens need; they take it as a parameter so tests can fake it. */
export interface HuntsService {
  list(): Promise<Result<Hunt[]>>;
  create(name: string, ring: Ring, minScore: number): Promise<Result<Hunt>>;
  candidates(huntId: string): Promise<Result<HuntCandidate[]>>;
  markSeen(id: string): Promise<Result<null>>;
  setPaused(huntId: string, paused: boolean): Promise<Result<null>>;
  remove(huntId: string): Promise<Result<null>>;
  /** Ask the server to scan the signed-in user's next tiles (about half a minute). */
  work(): Promise<Result<WorkResult>>;
}

/** The review queue shows this many candidates at most. */
export const QUEUE_LIMIT = 500;
/** Rough server time per tile, for the estimate shown before a hunt starts. */
export const SECONDS_PER_TILE = 12;
export const estimateHours = (tiles: number) => (tiles * SECONDS_PER_TILE) / 3600;

type Db = { data: unknown; error: { message: string } | null };

export function createHuntsService(client: SupabaseClient | null = getClient(), fetcher: typeof fetch = (u, i) => fetch(u, i)): HuntsService {
  const session = async (): Promise<{ token: string } | 'signed-out' | 'offline'> => {
    if (!client) return 'offline';
    try {
      const { data } = await client.auth.getSession();
      return data.session ? { token: data.session.access_token } : 'signed-out';
    } catch { return 'offline'; }
  };
  async function run<T>(fn: (db: SupabaseClient, token: string) => Promise<T | { error: string }>): Promise<Result<T>> {
    const s = await session();
    if (typeof s === 'string') return { error: s };
    try {
      const out = await fn(client!, s.token);
      if (out && typeof out === 'object' && 'error' in (out as object) && typeof (out as { error: unknown }).error === 'string') return out as { error: string };
      return { data: out as T };
    } catch (e) { return { error: (e as { db?: boolean }).db ? (e as Error).message : 'offline' }; }
  }
  const check = (r: Db) => { if (r.error) throw Object.assign(new Error(r.error.message), { db: true }); return r.data; };

  return {
    list: () => run(async (db) => check(await db.from('hunts').select('*').order('created_at', { ascending: false })) as Hunt[]),
    async create(name, ring, minScore) {
      const clean = name.trim().slice(0, 80);
      if (!clean) return { error: 'Name the hunt' };
      if (ring.length < 3) return { error: 'Outline the area with at least 3 points' };
      const km2 = areaKm2(ring);
      if (km2 > MAX_AREA_KM2) return { error: `Areas over ${MAX_AREA_KM2} km2 are too big for one hunt` };
      const tiles = huntTiles(ring);
      if (!tiles.length) return { error: 'Outline the area with at least 3 points' };
      const closed = [...ring, ring[0]];
      return run(async (db) => check(await db.rpc('hunt_create', {
        p_name: clean, p_area: { type: 'Polygon', coordinates: [closed] }, p_area_km2: Math.round(km2 * 100) / 100, p_tiles: tiles, p_min_score: minScore,
      })) as Hunt);
    },
    candidates: (huntId) => run(async (db) => check(await db.from('hunt_candidates').select('*').eq('hunt_id', huntId).order('score', { ascending: false }).limit(QUEUE_LIMIT)) as HuntCandidate[]),
    markSeen: (id) => run(async (db) => { check(await db.from('hunt_candidates').update({ seen: true }).eq('id', id)); return null; }),
    setPaused: (huntId, paused) => run(async (db) => { check(await db.from('hunts').update({ status: paused ? 'paused' : 'running' }).eq('id', huntId)); return null; }),
    remove: (huntId) => run(async (db) => { check(await db.from('hunts').delete().eq('id', huntId)); return null; }),
    work: () => run(async (_db, token) => {
      let res: Response;
      try {
        res = await fetcher('/api/hunt-work', { method: 'POST', headers: { authorization: `Bearer ${token}` } });
      } catch { return { error: 'offline' }; }
      if (res.status === 401) return { error: 'signed-out' };
      if (!res.ok) return { error: 'unavailable' };
      return (await res.json()) as WorkResult;
    }),
  };
}
