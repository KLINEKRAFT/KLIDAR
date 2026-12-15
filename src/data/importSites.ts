import { SITE_KINDS, EXACT_M, type KnownSite, type NewSite, type SiteKind } from './knownSites';

/**
 * Column order of Colin's research sheet when it has no header row:
 * ID, name, town, state, lat, lng, culture, period, first recorded, notes, source link, second link.
 */
const RESEARCH_COLS = ['ext_id', 'name', 'town', 'state', 'lat', 'lng', 'culture', 'period', 'first_recorded', 'notes', 'source_url', 'source_url2'];

const ALIASES: Record<string, string> = {
  id: 'ext_id', ext_id: 'ext_id', site_id: 'ext_id',
  name: 'name', site: 'name', site_name: 'name',
  town: 'town', city: 'town', nearest_town: 'town',
  state: 'state',
  lat: 'lat', latitude: 'lat',
  lng: 'lng', lon: 'lng', long: 'lng', longitude: 'lng',
  kind: 'kind', type: 'kind',
  culture: 'culture', period: 'period', date: 'period', dates: 'period',
  first_recorded: 'first_recorded', recorded: 'first_recorded', discovered: 'first_recorded',
  notes: 'notes', note: 'notes',
  source: 'source',
  source_url: 'source_url', url: 'source_url', link: 'source_url', source1: 'source_url',
  source_url2: 'source_url2', url2: 'source_url2', link2: 'source_url2', source2: 'source_url2',
  size_m: 'size_m', size: 'size_m',
  is_test: 'is_test', test: 'is_test',
  engine_score: 'engine_score', score: 'engine_score',
  engine_version: 'engine_version', engine: 'engine_version',
};

const decimals = (v: string) => (v.includes('.') ? v.trim().split('.')[1].replace(/[^0-9]/g, '').length : 0);

/** How far off a coordinate pair may be, from its number of decimals. */
export function precisionM(lat: string, lng: string): number {
  const d = Math.min(decimals(lat), decimals(lng));
  return d >= 4 ? EXACT_M : Math.round(0.5 * 111000 * 10 ** -d);
}

const asKind = (v?: string): SiteKind => {
  const k = (v ?? '').trim().toLowerCase();
  return (SITE_KINDS as readonly string[]).includes(k) ? (k as SiteKind) : 'other';
};

const asBool = (v: string | undefined, dflt: boolean) => {
  if (v === undefined || v.trim() === '') return dflt;
  return /^(true|yes|y|1|x)$/i.test(v.trim());
};

/** Split delimited text into rows, honouring double quotes. */
function rows(text: string, delim: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); out.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  return out;
}

const clean = (v?: string) => { const t = v?.trim(); return t ? t : null; };
/** An engine score is a number from 0 to 100; anything else is no score. */
const asScore = (v?: string) => { const t = v?.trim(); const n = t ? Number(t) : NaN; return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null; };
/** A web address worth linking: http or https only, so a sheet can never carry a script link. */
export const webUrl = (v?: string | null): string | null => { const t = v?.trim(); return t && /^https?:\/\//i.test(t) ? t : null; };

function fromRecord(r: Record<string, string>, line: string, errors: string[]): NewSite | null {
  const name = clean(r.name);
  if (!name) { errors.push(`${line}: missing name`); return null; }
  const lat = Number(r.lat), lng = Number(r.lng);
  if (!r.lat?.trim() || !r.lng?.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    errors.push(`${line}: latitude or longitude is not a number`);
    return null;
  }
  const precision_m = precisionM(r.lat, r.lng);
  return {
    ext_id: clean(r.ext_id), name, kind: asKind(r.kind), lat, lng, precision_m,
    size_m: r.size_m && Number.isFinite(Number(r.size_m)) ? Number(r.size_m) : null,
    town: clean(r.town), state: clean(r.state), culture: clean(r.culture), period: clean(r.period),
    first_recorded: clean(r.first_recorded), source: clean(r.source), source_url: webUrl(r.source_url),
    source_url2: webUrl(r.source_url2), notes: clean(r.notes),
    is_test: asBool(r.is_test, precision_m <= EXACT_M),
    engine_score: asScore(r.engine_score), engine_version: clean(r.engine_version),
  };
}

type Feature = { properties?: Record<string, unknown> | null; geometry?: { type: string; coordinates: unknown } | null };

function parseGeoJson(text: string): ParsedImport {
  const sites: NewSite[] = [], errors: string[] = [];
  const columns = new Set<string>(['name', 'lat', 'lng']);
  let gj: { features?: Feature[] };
  try { gj = JSON.parse(text); } catch { return { sites, errors: ['File is not valid GeoJSON'], columns }; }
  (gj.features ?? []).forEach((f, i) => {
    const p = Object.fromEntries(Object.entries(f.properties ?? {}).map(([k, v]) => [ALIASES[k.toLowerCase()] ?? k, v == null ? '' : String(v)]));
    Object.keys(p).forEach((k) => columns.add(k));
    const g = f.geometry;
    let lat: number, lng: number, outline: [number, number][] | null = null;
    if (g?.type === 'Point') {
      [lng, lat] = g.coordinates as [number, number];
    } else if (g?.type === 'Polygon') {
      outline = (g.coordinates as [number, number][][])[0];
      const pts = outline.slice(0, -1);
      lng = pts.reduce((s, c) => s + c[0], 0) / pts.length;
      lat = pts.reduce((s, c) => s + c[1], 0) / pts.length;
    } else { errors.push(`Feature ${i + 1}: only points and polygons are supported`); return; }
    const s = fromRecord({ ...p, lat: String(lat), lng: String(lng) }, `Feature ${i + 1}`, errors);
    if (s) {
      s.precision_m = EXACT_M;
      s.is_test = asBool(p.is_test, true);
      s.outline = outline;
      sites.push(s);
    }
  });
  return { sites, errors, columns };
}

/** `columns` names the fields the file carried, so a re-import can leave the others as they are. */
export interface ParsedImport { sites: NewSite[]; errors: string[]; columns: Set<string> }

/** Parse a CSV, TSV or GeoJSON file of known sites. */
export function parseImport(text: string, filename: string): ParsedImport {
  if (/\.(geo)?json$/i.test(filename) || text.trimStart().startsWith('{')) return parseGeoJson(text);
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = first.includes('\t') ? '\t' : ',';
  const all = rows(text, delim).filter((r) => r.some((c) => c.trim() !== ''));
  if (!all.length) return { sites: [], errors: ['File is empty'], columns: new Set() };
  const head = all[0].map((h) => ALIASES[h.trim().toLowerCase().replace(/\s+/g, '_')] ?? '');
  const hasHeader = head.includes('lat') && head.includes('lng');
  const cols = hasHeader ? head : RESEARCH_COLS;
  const body = hasHeader ? all.slice(1) : all;
  const sites: NewSite[] = [], errors: string[] = [];
  body.forEach((r, i) => {
    const rec: Record<string, string> = {};
    cols.forEach((c, k) => { if (c) rec[c] = r[k] ?? ''; });
    const s = fromRecord(rec, `Line ${i + (hasHeader ? 2 : 1)}`, errors);
    if (s) sites.push(s);
  });
  return { sites, errors, columns: new Set(cols.filter(Boolean)) };
}

const extKey = (v?: string | null) => (v ?? '').trim().toLowerCase();

/**
 * Sort incoming rows into new sites and updates to saved ones. A saved row matches on ext_id (trimmed,
 * any case). Rows with no ext_id are always new. If a file repeats an ext_id, the later row wins.
 */
export function planImport(existing: KnownSite[], incoming: NewSite[]): { add: NewSite[]; update: { id: string; patch: NewSite }[] } {
  const saved = new Map<string, string>();
  for (const s of existing) { const k = extKey(s.ext_id); if (k && !saved.has(k)) saved.set(k, s.id); }
  const last = new Map<string, number>();
  incoming.forEach((r, i) => { const k = extKey(r.ext_id); if (k) last.set(k, i); });
  const add: NewSite[] = [], update: { id: string; patch: NewSite }[] = [];
  incoming.forEach((row, i) => {
    const k = extKey(row.ext_id);
    if (k && last.get(k) !== i) return;
    const id = k ? saved.get(k) : undefined;
    if (id) update.push({ id, patch: row }); else add.push(row);
  });
  return { add, update };
}

/**
 * What an update writes for a matched row: the name, place and id always, and a field only when the file
 * had a column for it, so a column left out of the file cannot wipe what was set in the app. A row with no
 * engine version leaves the stored engine result as it is.
 */
export function updateFields(row: NewSite, columns: Set<string>): Partial<NewSite> {
  const keep = new Set(['ext_id', 'name', 'lat', 'lng', 'precision_m', ...columns]);
  if (row.engine_version == null) { keep.delete('engine_score'); keep.delete('engine_version'); }
  return Object.fromEntries(Object.entries(row).filter(([k]) => keep.has(k))) as Partial<NewSite>;
}
