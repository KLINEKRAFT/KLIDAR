import { toUtm } from '../geo/utm.js';

/**
 * Oklahoma Corporation Commission well records (RBDMS), a public ArcGIS layer.
 * Old and active oil and gas well pads are the most common mound look-alike in Oklahoma.
 */
export const OCC_WELLS_URL = 'https://gis.occ.ok.gov/server/rest/services/Hosted/RBDMS_WELLS/FeatureServer/2';
/** Oklahoma's extent; scans outside it do not ask. */
export const OKLAHOMA: [number, number, number, number] = [-103.01, 33.6, -94.42, 37.01];
const PAGE = 2000;
const MAX_PAGES = 5;

export interface Well { lng: number; lat: number; label: string; name: string }
export interface WellUtm { x: number; y: number; label: string; name: string }

const TYPE: Record<string, string> = {
  OIL: 'Oil well', GAS: 'Gas well', DRY: 'Dry hole', INJ: 'Injection well', SWD: 'Disposal well', OG: 'Oil and gas well',
  WSW: 'Water supply well', STRAT: 'Test hole', OBS: 'Observation well',
};
const STATUS: Record<string, string> = {
  AC: 'active', PA: 'plugged', TA: 'temporarily abandoned', SI: 'shut in', ND: 'not drilled', NE: 'new', SP: 'spudded',
};

/** "Gas well, plugged" from the record's type and status codes. */
export function wellLabel(a: { welltype?: unknown; wellstatus?: unknown }): string {
  const t = String(a.welltype ?? '').trim().toUpperCase();
  const s = String(a.wellstatus ?? '').trim().toUpperCase();
  const kind = TYPE[t] ?? (t ? `${t[0]}${t.slice(1).toLowerCase()} well` : 'Well');
  const status = STATUS[s] ?? (s ? s.toLowerCase() : '');
  return status ? `${kind}, ${status}` : kind;
}

const overlaps = (a: number[], b: number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
/** True when a lng/lat box touches Oklahoma, the only state with well records here. */
export const inOklahoma = (b: [number, number, number, number]) => overlaps(b, OKLAHOMA);

/**
 * Well records inside a lng/lat box. Only the box is sent, the same way the
 * stream lookup works. Never throws: a failed lookup gives the wells read so far and calls onMiss.
 */
export async function fetchWells(bounds: [number, number, number, number], fetcher: typeof fetch = fetch, onMiss: () => void = () => {}): Promise<Well[]> {
  if (!overlaps(bounds, OKLAHOMA)) return [];
  const out: Well[] = [];
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = new URLSearchParams({
        where: '1=1', geometry: bounds.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
        spatialRel: 'esriSpatialRelIntersects', outFields: 'well_name,well_num,welltype,wellstatus', returnGeometry: 'true',
        resultOffset: String(out.length), resultRecordCount: String(PAGE), f: 'json',
      });
      const res = await fetcher(`${OCC_WELLS_URL}/query?${q}`);
      if (!res.ok) { onMiss(); return out; }
      const j = (await res.json()) as { features?: { attributes?: Record<string, unknown>; geometry?: { x?: number; y?: number } }[]; exceededTransferLimit?: boolean; error?: unknown };
      if (j.error) { onMiss(); return out; }
      for (const f of j.features ?? []) {
        const x = f.geometry?.x, y = f.geometry?.y;
        if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        const a = f.attributes ?? {};
        out.push({ lng: x, lat: y, label: wellLabel(a), name: [a.well_name, a.well_num].filter((v) => v !== null && v !== undefined && String(v).trim()).join(' ').trim() });
      }
      if (!j.exceededTransferLimit || !j.features?.length) break;
    }
  } catch {
    onMiss(); // offline or refused: the scan goes on without wells
  }
  return out;
}

export const wellsToUtm = (wells: Well[], zone: number): WellUtm[] =>
  wells.map((w) => { const [x, y] = toUtm(w.lng, w.lat, zone); return { x, y, label: w.label, name: w.name }; });
