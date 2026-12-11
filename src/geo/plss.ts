import type { Result } from '../data/knownSites';

/** An Oklahoma section-township-range reference. */
export interface Plss { sec?: number; twp: number; twpDir: 'N' | 'S'; rng: number; rngDir: 'E' | 'W'; meridian: 'indian' | 'cimarron' }

const SERVICE = 'https://gis.blm.gov/arcgis/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer';
/** BLM principal meridian codes for Oklahoma. */
const MERIDIAN = { indian: '17', cimarron: '11' } as const;

/**
 * Read "S12 T19N R12E", "Sec 12 T19N R12E", "12-19N-12E" or "T19N R12E".
 * The Indian Meridian is assumed; add "CM" or "Cimarron" for the panhandle.
 */
export function parsePlss(text: string): Plss | null {
  let t = text.trim().toUpperCase();
  if (!t) return null;
  let meridian: Plss['meridian'] = 'indian';
  if (/CIMARRON|\bCM\b|(\d[EW])CM\b/.test(t)) { meridian = 'cimarron'; t = t.replace(/CIMARRON/g, ' ').replace(/(\d[EW])CM\b/g, '$1').replace(/\bCM\b/g, ' '); }
  t = t.replace(/\bIM\b|INDIAN( MERIDIAN)?/g, ' ').replace(/[,;]/g, ' ').replace(/\s+/g, ' ').trim();
  const labelled = /^(?:(?:S|SEC|SECTION)\.? ?(\d{1,2}) )?T(?:WP)?\.? ?(\d{1,2}) ?([NS]) R(?:NG)?\.? ?(\d{1,2}) ?([EW])$/.exec(t);
  const bare = /^(?:(\d{1,2})[- ])?(\d{1,2}) ?([NS])[- ](\d{1,2}) ?([EW])$/.exec(t);
  const m = labelled ?? bare;
  if (!m) return null;
  const twp = Number(m[2]), rng = Number(m[4]);
  if (twp < 1 || rng < 1) return null;
  const out: Plss = { twp, twpDir: m[3] as 'N' | 'S', rng, rngDir: m[5] as 'E' | 'W', meridian };
  if (m[1] !== undefined) {
    const sec = Number(m[1]);
    if (sec < 1 || sec > 36) return null;
    return { sec, ...out };
  }
  return out;
}

/** BLM CadNSDI identifiers: township PLSSID and section FRSTDIVID. */
export function plssIds(p: Plss): { plssid: string; frstdivid?: string } {
  const n3 = (v: number) => String(v).padStart(3, '0');
  const plssid = `OK${MERIDIAN[p.meridian]}${n3(p.twp)}0${p.twpDir}${n3(p.rng)}0${p.rngDir}0`;
  return p.sec ? { plssid, frstdivid: `${plssid}SN${String(p.sec).padStart(2, '0')}0` } : { plssid };
}

export const plssLabel = (p: Plss) =>
  `${p.sec ? `S${p.sec} ` : ''}T${p.twp}${p.twpDir} R${p.rng}${p.rngDir}${p.meridian === 'cimarron' ? ' CM' : ''}`;

/** Middle of the bounding box of polygon rings. */
export function ringCentre(rings: number[][][]): { lng: number; lat: number } {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const ring of rings) for (const [x, y] of ring) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const r = (v: number) => Math.round(v * 1e6) / 1e6;
  return { lng: r((w + e) / 2), lat: r((s + n) / 2) };
}

/** Look a section or township up in the BLM PLSS service (CORS allowed). */
export async function findPlss(p: Plss, fetchFn: typeof fetch = fetch): Promise<Result<{ lat: number; lng: number; label: string }>> {
  const ids = plssIds(p);
  const [layer, where] = ids.frstdivid ? [2, `FRSTDIVID='${ids.frstdivid}'`] : [1, `PLSSID='${ids.plssid}'`];
  const q = new URLSearchParams({ where, returnGeometry: 'true', outSR: '4326', geometryPrecision: '5', outFields: 'OBJECTID', f: 'json' });
  try {
    const res = await fetchFn(`${SERVICE}/${layer}/query?${q}`);
    if (!res.ok) return { error: 'offline' };
    const body = (await res.json()) as { features?: { geometry?: { rings?: number[][][] } }[] };
    const rings = body.features?.[0]?.geometry?.rings;
    if (!rings?.length) return { error: 'not-found' };
    return { data: { ...ringCentre(rings), label: plssLabel(p) } };
  } catch { return { error: 'offline' }; }
}
