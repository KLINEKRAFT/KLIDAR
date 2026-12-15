import type { SupabaseClient } from '@supabase/supabase-js';
import { toUtm } from '../geo/utm';
import type { KnownPoint } from '../scan/pipeline';
import type { KnownLatLng } from '../scan/client';

export const SITE_KINDS = ['burial', 'platform', 'house', 'effigy', 'earthwork', 'other'] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export interface KnownSite {
  id: string;
  ext_id?: string | null;
  name: string;
  kind: SiteKind;
  lat: number;
  lng: number;
  /** How far off the coordinates may be, metres. */
  precision_m: number;
  outline?: [number, number][] | null;
  size_m?: number | null;
  town?: string | null;
  state?: string | null;
  culture?: string | null;
  period?: string | null;
  first_recorded?: string | null;
  source?: string | null;
  source_url?: string | null;
  source_url2?: string | null;
  is_test: boolean;
  notes?: string | null;
  /** Best engine score for this site, or null when the engine missed it. */
  engine_score?: number | null;
  /** Engine version that produced engine_score. Null means never tested. */
  engine_version?: string | null;
}
export type NewSite = Omit<KnownSite, 'id'>;

export type Result<T> = { data: T } | { error: 'signed-out' | 'offline' | string };

/** Coordinates this precise or better count as exact. */
export const EXACT_M = 15;

const TABLE = 'known_sites';

async function ready(client: SupabaseClient | null): Promise<'ok' | 'signed-out' | 'offline'> {
  if (!client) return 'offline';
  const { data } = await client.auth.getSession();
  return data.session ? 'ok' : 'signed-out';
}

async function guard<T>(
  client: SupabaseClient | null,
  run: (c: SupabaseClient) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<Result<T>> {
  const state = await ready(client);
  if (state !== 'ok') return { error: state };
  try {
    const { data, error } = await run(client!);
    if (error) return { error: error.message };
    return { data: data as T };
  } catch {
    return { error: 'offline' };
  }
}

export const listSites = (c: SupabaseClient | null) =>
  guard<KnownSite[]>(c, (db) => db.from(TABLE).select('*').order('name'));

export const addSites = (c: SupabaseClient | null, sites: NewSite[]) =>
  guard<KnownSite[]>(c, (db) => db.from(TABLE).insert(sites).select());

export const updateSite = (c: SupabaseClient | null, id: string, patch: Partial<NewSite>) =>
  guard<KnownSite[]>(c, (db) => db.from(TABLE).update(patch).eq('id', id).select());

export const deleteSite = (c: SupabaseClient | null, id: string) =>
  guard<null>(c, (db) => db.from(TABLE).delete().eq('id', id));

/** Radius a site covers: half its size, at least 15 m, at least its precision. */
export const siteRadius = (s: KnownSite) => Math.max(EXACT_M, (s.size_m ?? 0) / 2, s.precision_m);

/** Known sites in a scan's UTM zone (for accuracy checks). */
export function toKnownPoints(sites: KnownSite[], zone: number): KnownPoint[] {
  return sites.map((s) => {
    const [x, y] = toUtm(s.lng, s.lat, zone);
    return { id: s.id, x, y, radiusM: siteRadius(s) };
  });
}

/** Sites precise enough to mark a candidate as already recorded. */
export function toKnownLatLng(sites: KnownSite[]): KnownLatLng[] {
  return sites.filter((s) => s.precision_m <= 100).map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, radiusM: siteRadius(s) }));
}

/** The engine result for the sheet. Null when no version is stored; a version with no score is a miss. */
export function engineLine(s: Pick<KnownSite, 'engine_score' | 'engine_version'>): string | null {
  if (!s.engine_version) return null;
  return s.engine_score == null
    ? `Engine ${s.engine_version} · missed`
    : `Engine ${s.engine_version} · found · score ${Math.round(s.engine_score)}`;
}

/** The park id (US-nnn) of an ext_id such as US-001 or US-001:craig; null for anything else. */
export function parkId(extId?: string | null): string | null {
  const m = /^(US-\d{3})(?::[a-z0-9-]+)?$/i.exec((extId ?? '').trim());
  return m ? m[1].toUpperCase() : null;
}

/** West, south, east, north of some points; null when there are none. */
export function boundsOf(sites: Pick<KnownSite, 'lat' | 'lng'>[]): [number, number, number, number] | null {
  if (!sites.length) return null;
  const lngs = sites.map((s) => s.lng);
  const lats = sites.map((s) => s.lat);
  return [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)];
}

/** Names in reading order: Mound 2 before Mound 10, Mound B before Mound B1, case ignored. */
export const naturalCompare = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });

/** True when any row belongs to the park: the bare park row or one of its mounds. */
export function hasParkRow(sites: Pick<KnownSite, 'ext_id'>[], park: string): boolean {
  const p = park.toUpperCase();
  return sites.some((s) => parkId(s.ext_id) === p);
}

/** A park's mound rows (US-nnn:suffix), sorted by name. The bare park row is left out. */
export function parkMounds(sites: KnownSite[], park: string): KnownSite[] {
  const p = park.toUpperCase();
  return sites
    .filter((s) => (s.ext_id ?? '').includes(':') && parkId(s.ext_id) === p)
    .sort((a, b) => naturalCompare(a.name, b.name) || naturalCompare(a.ext_id ?? '', b.ext_id ?? ''));
}

/** The engine result in a few words for a list row; null when never tested. */
export function engineShort(s: Pick<KnownSite, 'engine_score' | 'engine_version'>): string | null {
  if (!s.engine_version) return null;
  return s.engine_score == null ? 'missed' : `found ${Math.round(s.engine_score)}`;
}
