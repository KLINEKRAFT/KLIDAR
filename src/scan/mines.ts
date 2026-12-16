import { toUtm } from '../geo/utm.js';

/**
 * USGS prospect- and mine-related features digitised from 7.5- and 15-minute topographic maps (USMIN),
 * a public WFS. Its polygons outline tailings, mine dumps, strip mines, pits and disturbed ground.
 * Mine waste was the strongest look-alike in the 2026-12-16 look-alike sweep: at Picher (Tar Creek)
 * engine 0.12.1 scored chat piles 84 to 96, and 18 of the 24 best picks there sit on or within 30 m of a
 * mapped tailings or dump outline. None of 30 mound parks checked has mapped mine ground within 800 m.
 */
export const USMIN_WFS_URL = 'https://mrdata.usgs.gov/services/wfs/usmin';
/** A slow mine lookup must not hold up a scan: past this the scan goes on without it. */
export const MINES_TIMEOUT_MS = 8000;
/** The service answers in GML only, a few hundred features per scan box at most. */
const MAX_FEATURES = 5000;

export interface Mine { ring: [number, number][]; label: string }
export interface MineUtm { ring: [number, number][]; label: string }

const KIND: Record<string, string> = {
  'tailings - undifferentiated': 'tailings',
  'tailings - pond': 'tailings pond',
  'mine dump': 'mine dump',
  'strip mine': 'strip mine',
  'disturbed surface': 'disturbed mine ground',
};

/** "Mapped tailings (Picher 1961 map)" from the feature type and the map it was drawn from. */
export function mineLabel(type: string, topo: string, year: string): string {
  const t = type.trim();
  const kind = KIND[t.toLowerCase()] ?? (t ? t.toLowerCase() : '');
  const map = [topo.trim(), year.trim()].filter(Boolean).join(' ');
  return kind ? `Mapped ${kind}${map ? ` (${map} map)` : ''}` : 'Mapped mine ground';
}

const field = (blk: string, name: string) => (blk.match(new RegExp(`<ms:${name}>([^<]*)<`)) ?? [])[1] ?? '';

/**
 * Mapped mine ground inside a lng/lat box. Only the box is sent, the same way the well and stream
 * lookups work. Never throws: a failed lookup gives none, and the scan judges rises by shape alone.
 */
export async function fetchMines(bounds: [number, number, number, number], fetcher: typeof fetch = fetch): Promise<Mine[]> {
  const q = new URLSearchParams({
    service: 'WFS', version: '1.1.0', request: 'GetFeature', typeName: 'polygons',
    bbox: bounds.join(','), maxFeatures: String(MAX_FEATURES),
  });
  try {
    const res = await fetcher(`${USMIN_WFS_URL}?${q}`);
    if (!res.ok) return [];
    const xml = await res.text();
    const out: Mine[] = [];
    for (const m of xml.matchAll(/<ms:polygons\b[\s\S]*?<\/ms:polygons>/g)) {
      const blk = m[0];
      // The outer ring of each polygon; GML 3.1 in EPSG:4326 lists latitude first.
      const pos = blk.match(/<gml:exterior>[\s\S]*?<gml:posList[^>]*>([^<]*)</);
      if (!pos) continue;
      const v = pos[1].trim().split(/\s+/).map(Number);
      const ring: [number, number][] = [];
      for (let i = 0; i + 1 < v.length; i += 2) if (Number.isFinite(v[i]) && Number.isFinite(v[i + 1])) ring.push([v[i + 1], v[i]]);
      if (ring.length < 3) continue;
      out.push({ ring, label: mineLabel(field(blk, 'ftr_type'), field(blk, 'topo_name'), field(blk, 'topo_date')) });
    }
    return out;
  } catch {
    return [];
  }
}

export const minesToUtm = (mines: Mine[], zone: number): MineUtm[] =>
  mines.map((m) => ({ ring: m.ring.map(([lng, lat]) => toUtm(lng, lat, zone) as [number, number]), label: m.label }));
