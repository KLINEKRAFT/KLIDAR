import { strToU8, zipSync, type Zippable } from 'fflate';
import { STATUS_LABEL, findNumber, type Find } from './types';

export interface SnapFile { findId: string; name: string; bytes: Uint8Array }

/** File name for a find's i-th snapshot (0-based): N-07-1.jpg. */
export const snapshotName = (f: Pick<Find, 'seq'>, i: number) => `${findNumber(f)}-${i + 1}.jpg`;

const COLS = ['number', 'status', 'confidence', 'score', 'lat', 'lng', 'height_m', 'diameter_m', 'alt', 'first_seen', 'last_seen', 'notes'] as const;
const TEXT_COLS = new Set<string>(['number', 'status', 'alt', 'first_seen', 'last_seen', 'notes']);

const cell = (v: unknown, text = false): string => {
  let s = v == null ? '' : String(v);
  // A spreadsheet runs a text cell that starts with = + - @ (or a tab or return before one) as a formula.
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function findsCsv(finds: Find[]): string {
  const rows = finds.map((f) => [findNumber(f), f.status, f.confidence, f.score, f.lat.toFixed(6), f.lng.toFixed(6), f.height_m, f.diameter_m, f.alt, f.first_seen, f.last_seen, f.notes]
    .map((v, i) => cell(v, TEXT_COLS.has(COLS[i]))).join(','));
  return [COLS.join(','), ...rows].join('\r\n') + '\r\n';
}

const props = (f: Find) => ({
  number: findNumber(f), status: f.status, confidence: f.confidence, score: f.score, height_m: f.height_m, diameter_m: f.diameter_m,
  alt: f.alt, first_seen: f.first_seen, last_seen: f.last_seen, last_scan_missing: f.last_scan_missing, notes: f.notes,
});

const closed = (ring: [number, number][]) => {
  const r = ring.map((p) => [p[0], p[1]]);
  const [a, b] = [r[0], r[r.length - 1]];
  if (a[0] !== b[0] || a[1] !== b[1]) r.push([a[0], a[1]]);
  return r;
};

export function findsGeoJson(finds: Find[]) {
  return {
    type: 'FeatureCollection' as const,
    features: finds.map((f) => ({
      type: 'Feature' as const,
      properties: props(f),
      geometry: f.outline && f.outline.length >= 3
        ? { type: 'Polygon' as const, coordinates: [closed(f.outline)] }
        : { type: 'Point' as const, coordinates: [f.lng, f.lat] },
    })),
  };
}

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function findsKml(finds: Find[], snapshotNames: Map<string, string[]>): string {
  const marks = finds.map((f) => {
    const imgs = (snapshotNames.get(f.id) ?? []).map((n) => `<img src="files/${esc(n)}" width="320"/>`).join('');
    const lines = [
      `Status: ${STATUS_LABEL[f.status]}`, `Score: ${f.score}`, f.confidence ? `Your confidence: ${f.confidence}/5` : '',
      f.height_m != null ? `Rise: ${f.height_m.toFixed(1)} m` : '', f.diameter_m != null ? `Across: ${Math.round(f.diameter_m)} m` : '',
      f.alt ? `Could also be: ${f.alt}` : '', `Last seen: ${f.last_seen.slice(0, 10)}`, f.notes ? `Notes: ${f.notes}` : '',
      'A possibility, not a confirmed site.',
    ].filter(Boolean).map(esc).join('<br/>');
    const geom = f.outline && f.outline.length >= 3
      ? `<MultiGeometry><Point><coordinates>${f.lng},${f.lat},0</coordinates></Point><Polygon><outerBoundaryIs><LinearRing><coordinates>${closed(f.outline).map((p) => `${p[0]},${p[1]},0`).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></MultiGeometry>`
      : `<Point><coordinates>${f.lng},${f.lat},0</coordinates></Point>`;
    return `<Placemark><name>${esc(findNumber(f))}</name><styleUrl>#find</styleUrl><description><![CDATA[${lines}${imgs ? '<br/>' + imgs : ''}]]></description>${geom}</Placemark>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>KLIDAR finds</name>` +
    `<Style id="find"><IconStyle><color>ff3ad0ff</color></IconStyle><LineStyle><color>ff3ad0ff</color><width>2</width></LineStyle><PolyStyle><fill>0</fill></PolyStyle></Style>` +
    marks.join('') + `</Document></kml>\n`;
}

const namesByFind = (snaps: SnapFile[]) => {
  const m = new Map<string, string[]>();
  for (const s of snaps) m.set(s.findId, [...(m.get(s.findId) ?? []), s.name]);
  return m;
};

export function buildKmz(finds: Find[], snaps: SnapFile[]): Uint8Array {
  const files: Zippable = { 'doc.kml': strToU8(findsKml(finds, namesByFind(snaps))) };
  for (const s of snaps) files[`files/${s.name}`] = [s.bytes, { level: 0 }];
  return zipSync(files);
}

export function buildZip(finds: Find[], snaps: SnapFile[]): Uint8Array {
  const files: Zippable = {
    'klidar-finds.csv': strToU8(findsCsv(finds)),
    'klidar-finds.geojson': strToU8(JSON.stringify(findsGeoJson(finds), null, 1)),
  };
  for (const s of snaps) files[`snapshots/${s.name}`] = [s.bytes, { level: 0 }];
  return zipSync(files);
}
