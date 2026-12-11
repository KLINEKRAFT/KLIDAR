import type { SupabaseClient } from '@supabase/supabase-js';
import type { Candidate } from '../state/store';
import type { Result } from '../data/knownSites';
import { getClient } from '../data/supabase';
import type { Find, Sighting, Snapshot, SnapshotWithUrl } from './types';

export const BUCKET = 'find-snapshots';
export const SIGNED_URL_SECONDS = 3600;

export interface SightingRow { find_id: string; score: number; height_m: number; diameter_m: number; engine_version: string }

/** Everything the notebook needs from Supabase; screens take it as a parameter so tests can fake it. */
export interface FindsService {
  list(): Promise<Result<Find[]>>;
  sightings(findId: string): Promise<Result<Sighting[]>>;
  save(c: Candidate, engine: string): Promise<Result<Find>>;
  addSightings(rows: SightingRow[]): Promise<Result<null>>;
  update(id: string, patch: Partial<Pick<Find, 'status' | 'confidence' | 'notes' | 'last_seen' | 'last_scan_missing'>>): Promise<Result<null>>;
  markMissing(ids: string[], missing: boolean): Promise<Result<null>>;
  remove(id: string): Promise<Result<null>>;
  snapshots(findId: string): Promise<Result<SnapshotWithUrl[]>>;
  addSnapshot(findId: string, blob: Blob, meta: { view: string; width: number; height: number; caption?: string }): Promise<Result<Snapshot>>;
  /** Raw bytes of a snapshot, for exports. */
  snapshotBytes(path: string): Promise<Result<Uint8Array>>;
}

type Db = { data: unknown; error: { message: string } | null };

export function createFindsService(client: SupabaseClient | null = getClient()): FindsService {
  const uid = async (): Promise<string | 'signed-out' | 'offline'> => {
    if (!client) return 'offline';
    try {
      const { data } = await client.auth.getSession();
      return data.session?.user.id ?? 'signed-out';
    } catch { return 'offline'; }
  };
  async function run<T>(fn: (db: SupabaseClient, user: string) => Promise<T | { error: string }>): Promise<Result<T>> {
    const u = await uid();
    if (u === 'signed-out' || u === 'offline') return { error: u };
    try {
      const out = await fn(client!, u);
      if (out && typeof out === 'object' && 'error' in (out as object) && typeof (out as { error: unknown }).error === 'string') return out as { error: string };
      return { data: out as T };
    } catch (e) { return { error: (e as { db?: boolean }).db ? (e as Error).message : 'offline' }; }
  }
  const check = (r: Db) => { if (r.error) throw Object.assign(new Error(r.error.message), { db: true }); return r.data; };

  return {
    list: () => run(async (db) => check(await db.from('finds').select('*').order('seq')) as Find[]),
    sightings: (findId) => run(async (db) => check(await db.from('find_sightings').select('*').eq('find_id', findId).order('seen_at')) as Sighting[]),
    save: (c, engine) => run(async (db) => {
      const seq = check(await db.rpc('next_find_seq')) as number;
      const find = check(await db.from('finds').insert({
        seq, lat: c.lat, lng: c.lng, outline: c.outline, score: c.score, height_m: c.riseM, diameter_m: c.diameterM,
        evidence: c.evidence, alt: c.alt, status: 'new',
      }).select().single()) as Find;
      // The first sighting is best effort: failing here must not make a retry create a duplicate find.
      await db.from('find_sightings').insert({ find_id: find.id, score: c.score, height_m: c.riseM, diameter_m: c.diameterM, engine_version: engine });
      return find;
    }),
    addSightings: (rows) => run(async (db) => { if (rows.length) check(await db.from('find_sightings').insert(rows)); return null; }),
    update: (id, patch) => run(async (db) => { check(await db.from('finds').update(patch).eq('id', id)); return null; }),
    markMissing: (ids, missing) => run(async (db) => { if (ids.length) check(await db.from('finds').update({ last_scan_missing: missing }).in('id', ids)); return null; }),
    remove: (id) => run(async (db, user) => {
      // Remove everything in the find's folder, including images whose row was never recorded.
      const folder = `${user}/${id}`;
      const listed = await db.storage.from(BUCKET).list(folder, { limit: 1000 });
      if (listed.error) return { error: listed.error.message };
      const paths = (listed.data ?? []).map((o) => `${folder}/${o.name}`);
      // Rows go first: if the files then fail to go, nothing points at a missing image,
      // and the next Delete lists the folder again and removes what is left.
      check(await db.from('find_snapshots').delete().eq('find_id', id));
      if (paths.length) {
        const r = await db.storage.from(BUCKET).remove(paths);
        if (r.error) return { error: r.error.message };
      }
      check(await db.from('finds').delete().eq('id', id));
      return null;
    }),
    snapshots: (findId) => run(async (db) => {
      const snaps = check(await db.from('find_snapshots').select('*').eq('find_id', findId).order('taken_at')) as Snapshot[];
      if (!snaps.length) return [] as SnapshotWithUrl[];
      const signed = await db.storage.from(BUCKET).createSignedUrls(snaps.map((s) => s.path), SIGNED_URL_SECONDS);
      if (signed.error) return { error: signed.error.message };
      const urls = new Map((signed.data ?? []).map((x) => [x.path, x.signedUrl]));
      return snaps.map((s) => ({ ...s, url: urls.get(s.path) ?? '' }));
    }),
    addSnapshot: (findId, blob, meta) => run(async (db, user) => {
      const path = `${user}/${findId}/${Date.now()}.jpg`;
      const up = await db.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (up.error) return { error: up.error.message };
      const row = await db.from('find_snapshots').insert({ find_id: findId, path, view: meta.view, width: meta.width, height: meta.height, caption: meta.caption ?? null }).select().single();
      if (row.error) {
        await db.storage.from(BUCKET).remove([path]);
        throw Object.assign(new Error(row.error.message), { db: true });
      }
      return row.data as Snapshot;
    }),
    snapshotBytes: (path) => run(async (db) => {
      const r = await db.storage.from(BUCKET).download(path);
      if (r.error || !r.data) return { error: r.error?.message ?? 'missing' };
      return new Uint8Array(await r.data.arrayBuffer());
    }),
  };
}
