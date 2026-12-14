// Reads a bulk survey file: one JSON document listing many areas to scan. Pure, so it can be tested without files.
// The file holds locations, so nothing here logs or sends its contents anywhere.
import { huntTiles, areaKm2, MAX_AREA_KM2, type Ring } from '../src/hunt/tiles.js';
import type { Area } from './jobs.js';

export const MAX_AREAS = 1000;
export const MAX_SURVEY_TILES = 5000;
export const DEFAULT_RADIUS_M = 500;
export const MIN_RADIUS_M = 50;
export const MAX_RADIUS_M = 20000;
const CIRCLE_POINTS = 24;

export interface SurveyArea { name: string; ring: Ring; box: Area; tiles: number }
export interface Rejected { index: number; name: string; reason: string }
export interface ParsedSurvey { name?: string; minScore?: number; areas: SurveyArea[]; rejected: Rejected[]; tiles: number }

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const has = (o: Raw, ...keys: string[]) => keys.some((k) => o[k] !== undefined);

function circle(lat: number, lng: number, radiusM: number): Ring {
  const dLat = radiusM / 111000, dLng = radiusM / (111000 * Math.cos((lat * Math.PI) / 180));
  return Array.from({ length: CIRCLE_POINTS }, (_, i) => {
    const t = (i / CIRCLE_POINTS) * 2 * Math.PI;
    return [lng + dLng * Math.cos(t), lat + dLat * Math.sin(t)] as [number, number];
  });
}

/** The ring an area describes, or the reason it cannot be used. */
function ringOf(a: Raw): Ring | string {
  const kinds = [has(a, 'lat', 'lng', 'radius_m'), has(a, 'west', 'south', 'east', 'north'), has(a, 'outline')].filter(Boolean).length;
  if (kinds === 0) return 'It needs a centre (lat, lng), a box (west, south, east, north) or an outline.';
  if (kinds > 1) return 'It has more than one shape; give only one of a centre, a box or an outline.';
  if (has(a, 'outline')) {
    const o = a.outline;
    if (!Array.isArray(o) || !o.every((p) => Array.isArray(p) && num(p[0]) && num(p[1]))) return 'The outline must be a list of [lng, lat] number pairs.';
    let ring = o.map((p) => [p[0], p[1]] as [number, number]);
    const first = ring[0], last = ring[ring.length - 1];
    if (ring.length > 1 && first[0] === last[0] && first[1] === last[1]) ring = ring.slice(0, -1);
    if (ring.length < 3) return 'The outline needs at least three points.';
    return ring;
  }
  if (has(a, 'west', 'south', 'east', 'north')) {
    const { west, south, east, north } = a;
    if (!num(west) || !num(south) || !num(east) || !num(north)) return 'The box needs west, south, east and north as numbers in degrees.';
    if (west >= east || south >= north) return 'The box needs west less than east and south less than north.';
    return [[west, south], [east, south], [east, north], [west, north]];
  }
  const { lat, lng } = a;
  const radius = a.radius_m === undefined ? DEFAULT_RADIUS_M : a.radius_m;
  if (!num(lat) || !num(lng)) return 'The centre needs lat and lng as numbers in degrees.';
  if (!num(radius) || radius < MIN_RADIUS_M || radius > MAX_RADIUS_M) return `radius_m must be from ${MIN_RADIUS_M} to ${MAX_RADIUS_M} metres.`;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return 'The centre is outside the world; check that lat and lng are not swapped.';
  return circle(lat, lng, radius);
}

/** A GeoJSON feature as a plain area, or the reason it cannot be used. */
function fromFeature(f: unknown): Raw | string {
  if (!isObj(f) || !isObj(f.geometry)) return 'It is not a GeoJSON feature with a geometry.';
  const props = isObj(f.properties) ? f.properties : {};
  const g = f.geometry;
  if (g.type === 'Polygon' && Array.isArray(g.coordinates)) return { name: props.name, outline: g.coordinates[0] };
  if (g.type === 'Point' && Array.isArray(g.coordinates)) return { name: props.name, lng: g.coordinates[0], lat: g.coordinates[1], radius_m: props.radius_m };
  return 'Only a Polygon or a Point (with radius_m) can be an area.';
}

export function parseSurvey(text: string): { data: ParsedSurvey } | { error: string } {
  let doc: unknown;
  try { doc = JSON.parse(text); } catch { return { error: 'The file is not valid JSON.' }; }
  const geo = isObj(doc) && doc.type === 'FeatureCollection' && Array.isArray(doc.features);
  const list: unknown = Array.isArray(doc) ? doc : geo ? (doc as Raw).features : isObj(doc) ? doc.areas : null;
  if (!Array.isArray(list)) return { error: 'The file needs a list of areas: an "areas" array, a bare array, or a GeoJSON FeatureCollection.' };
  if (!list.length) return { error: 'The file has no areas.' };
  if (list.length > MAX_AREAS) return { error: `The file has ${list.length} areas; one survey takes at most ${MAX_AREAS} areas.` };

  const areas: SurveyArea[] = [], rejected: Rejected[] = [];
  const used = new Map<string, number>();
  list.forEach((item, i) => {
    const index = i + 1;
    const raw = geo ? fromFeature(item) : isObj(item) ? item : 'It is not an object.';
    const given = typeof raw !== 'string' && typeof raw.name === 'string' ? raw.name.trim().slice(0, 80) : '';
    let name = given || `Area ${index}`;
    const reject = (reason: string) => { rejected.push({ index, name, reason }); };
    if (typeof raw === 'string') return reject(raw);
    const ring = ringOf(raw);
    if (typeof ring === 'string') return reject(ring);
    const lngs = ring.map((p) => p[0]), lats = ring.map((p) => p[1]);
    const box: Area = { west: Math.min(...lngs), south: Math.min(...lats), east: Math.max(...lngs), north: Math.max(...lats) };
    if (box.south < -90 || box.north > 90 || box.west < -180 || box.east > 180) return reject('It is outside the world; check that lat and lng are not swapped.');
    const km2 = areaKm2(ring);
    if (km2 > MAX_AREA_KM2) return reject(`It covers ${Math.round(km2)} km2; one area can be at most ${MAX_AREA_KM2} km2.`);
    const tiles = huntTiles(ring).length;
    if (!tiles) return reject('It is too small to scan.');
    const key = name.toLowerCase();
    const seen = (used.get(key) ?? 0) + 1;
    used.set(key, seen);
    if (seen > 1) name = `${name} ${seen}`;
    areas.push({ name, ring, box, tiles });
  });
  if (!areas.length) return { error: `None of the ${list.length} area${list.length === 1 ? '' : 's'} in the file can be used. First problem: ${rejected[0].reason}` };
  const tiles = areas.reduce((s, a) => s + a.tiles, 0);
  if (tiles > MAX_SURVEY_TILES) return { error: `The areas add up to ${tiles} tiles; one survey takes at most ${MAX_SURVEY_TILES} tiles. Split the file or use smaller areas.` };
  const out: ParsedSurvey = { areas, rejected, tiles };
  if (isObj(doc) && typeof doc.name === 'string' && doc.name.trim()) out.name = doc.name.trim().slice(0, 80);
  if (isObj(doc) && num(doc.min_score) && doc.min_score >= 0 && doc.min_score <= 100) out.minScore = doc.min_score;
  return { data: out };
}
