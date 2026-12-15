import { parseImport, planImport, precisionM, updateFields } from '../../src/data/importSites';
import type { KnownSite, NewSite } from '../../src/data/knownSites';

const COLIN = 'US-001\tSpiro Mounds\tSpiro\tOK\t35.2\t-94.6\tMississippian / ancestral Caddoan ceremonial center\tc. 850–1450 CE (mound center)\t1913–1914\tEarly archaeological visit by J. B. Thoburn; public center opened 1978.\thttps://www.jstor.org/stable/10.3998/mpub.11395516\thttps://www.okhistory.org/sites/spiromounds';

test("Colin's research row imports as is", () => {
  const { sites, errors } = parseImport(COLIN, 'sites.tsv');
  expect(errors).toEqual([]);
  expect(sites).toHaveLength(1);
  const s = sites[0];
  expect(s).toMatchObject({
    ext_id: 'US-001', name: 'Spiro Mounds', town: 'Spiro', state: 'OK', lat: 35.2, lng: -94.6,
    culture: 'Mississippian / ancestral Caddoan ceremonial center', period: 'c. 850–1450 CE (mound center)',
    first_recorded: '1913–1914', source_url: 'https://www.jstor.org/stable/10.3998/mpub.11395516',
    source_url2: 'https://www.okhistory.org/sites/spiromounds', kind: 'other',
  });
  expect(s.precision_m).toBeGreaterThan(1000);
  expect(s.is_test).toBe(false);
});

test('precision follows the number of decimals', () => {
  expect(precisionM('35.3119', '-94.5686')).toBe(15);
  expect(precisionM('35.31', '-94.5686')).toBe(555);
  expect(precisionM('35.2', '-94.6')).toBe(5550);
});

test('a CSV with a header row maps columns by name, quotes included', () => {
  const csv = 'name,lat,lng,kind,source,source_url,is_test,notes\n"Craig Mound, Spiro",35.31402,-94.56460,burial,Wikipedia,https://x,true,"four joined mounds"\nBad row,abc,-94.5,house,,,,\n,35.1,-94.1,house,,,,';
  const { sites, errors } = parseImport(csv, 'sites.csv');
  expect(sites).toHaveLength(1);
  expect(sites[0]).toMatchObject({ name: 'Craig Mound, Spiro', kind: 'burial', is_test: true, precision_m: 15, notes: 'four joined mounds' });
  expect(errors).toEqual(['Line 3: latitude or longitude is not a number', 'Line 4: missing name']);
});

test('precise sites go in the test set by default; is_test can turn it off', () => {
  const { sites } = parseImport('name,lat,lng\nA,35.31402,-94.56460\nB,35.3,-94.5', 'a.csv');
  expect(sites.map((s) => s.is_test)).toEqual([true, false]);
  const off = parseImport('name,lat,lng,is_test\nA,35.31402,-94.56460,no', 'a.csv').sites[0];
  expect(off.is_test).toBe(false);
});

test('GeoJSON points and polygons import', () => {
  const gj = JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { name: 'P', kind: 'house' }, geometry: { type: 'Point', coordinates: [-94.5646, 35.31402] } },
    { type: 'Feature', properties: { name: 'Poly' }, geometry: { type: 'Polygon', coordinates: [[[-94.1, 35.1], [-94.0, 35.1], [-94.0, 35.2], [-94.1, 35.1]]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-94, 35] } },
  ] });
  const { sites, errors } = parseImport(gj, 'sites.geojson');
  expect(sites.map((s) => s.name)).toEqual(['P', 'Poly']);
  expect(sites[1].outline).toHaveLength(4);
  expect(sites[1].lat).toBeCloseTo(35.133, 2);
  expect(errors).toEqual(['Feature 3: missing name']);
});

test('source links keep only http and https addresses', () => {
  const csv = 'name,lat,lng,source_url,source_url2\nA,35.1,-94.1,javascript:alert(1),https://ok.example/x\nB,35.2,-94.2,HTTP://ok.example/y,data:text/html;base64,AAAA';
  const { sites } = parseImport(csv, 'sites.csv');
  expect(sites[0].source_url).toBeNull();
  expect(sites[0].source_url2).toBe('https://ok.example/x');
  expect(sites[1].source_url).toBe('HTTP://ok.example/y');
  expect(sites[1].source_url2).toBeNull();
});

test('the engine columns are read, with a score outside 0 to 100 or not a number left empty', () => {
  const ok = parseImport('ext_id,name,lat,lng,size_m,engine_score,engine_version\nUS-001:a,Mound A,1.50000,2.50000,40,67,0.8.1', 'm.csv');
  expect(ok.errors).toEqual([]);
  expect(ok.sites[0]).toMatchObject({ ext_id: 'US-001:a', size_m: 40, engine_score: 67, engine_version: '0.8.1' });
  for (const bad of ['', 'abc', '140', '-3']) {
    const r = parseImport(`name,lat,lng,engine_score,engine_version\nA,1.50000,2.50000,${bad},0.8.1`, 'm.csv');
    expect(r.sites[0].engine_score, bad).toBeNull();
    expect(r.sites[0].engine_version, bad).toBe('0.8.1');
  }
  const alias = parseImport('name,lat,lng,score,engine\nA,1.50000,2.50000,12,0.9.0', 'm.csv').sites[0];
  expect(alias).toMatchObject({ engine_score: 12, engine_version: '0.9.0' });
  expect(parseImport('name,lat,lng\nA,1.50000,2.50000', 'm.csv').sites[0]).toMatchObject({ engine_score: null, engine_version: null });
});

const incoming = (p: Partial<NewSite>): NewSite => ({ name: 'N', kind: 'burial', lat: 1.5, lng: 2.5, precision_m: 15, is_test: true, ...p });
const saved = (p: Partial<KnownSite>): KnownSite => ({ id: 'x', ...incoming({}), ...p }) as KnownSite;

test('planImport updates a saved row with the same ext_id, ignoring case and spaces, and adds the rest', () => {
  const rowA = incoming({ ext_id: 'us-001:A ' }), rowNew = incoming({ ext_id: 'US-001:b' });
  const plan = planImport([saved({ id: 'x', ext_id: 'US-001:a' })], [rowA, rowNew]);
  expect(plan.update).toEqual([{ id: 'x', patch: rowA }]);
  expect(plan.add).toEqual([rowNew]);
});

test('planImport with the same ext_id twice in a file keeps the later row only', () => {
  const first = incoming({ ext_id: 'US-001:a', name: 'first' }), second = incoming({ ext_id: 'US-001:a', name: 'second' });
  expect(planImport([], [first, second])).toEqual({ add: [second], update: [] });
  const again = planImport([saved({ id: 'x', ext_id: 'US-001:a' })], [first, second]);
  expect(again).toEqual({ add: [], update: [{ id: 'x', patch: second }] });
});

test('planImport always adds rows that have no ext_id', () => {
  const a = incoming({ name: 'A' }), b = incoming({ name: 'B' });
  expect(planImport([saved({ ext_id: null })], [a, b])).toEqual({ add: [a, b], update: [] });
});

test('parseImport says which columns the file had, so a re-import can leave the others alone', () => {
  const csv = parseImport('ext_id,name,lat,lng,notes\nUS-001:a,A,1.50000,2.50000,hello', 'm.csv');
  expect([...csv.columns].sort()).toEqual(['ext_id', 'lat', 'lng', 'name', 'notes']);
  const research = parseImport('US-001\tSpiro Mounds\tSpiro\tOK\t35.2\t-94.6', 'r.tsv');
  expect(research.columns.has('kind')).toBe(false);
  expect(research.columns.has('town')).toBe(true);
  const gj = parseImport(JSON.stringify({ features: [{ properties: { name: 'A', kind: 'house' }, geometry: { type: 'Point', coordinates: [2.5, 1.5] } }] }), 'a.geojson');
  expect(gj.columns.has('kind')).toBe(true);
  expect(gj.columns.has('size_m')).toBe(false);
});

test('updateFields keeps only what the file had, and always the place and name', () => {
  const row = parseImport('ext_id,name,lat,lng,notes\nUS-001:a,A,1.50000,2.50000,hello', 'm.csv');
  const patch = updateFields(row.sites[0], row.columns);
  expect(patch).toEqual({ ext_id: 'US-001:a', name: 'A', lat: 1.5, lng: 2.5, precision_m: 15, notes: 'hello' });
  for (const k of ['kind', 'is_test', 'size_m', 'source', 'town']) expect(patch, k).not.toHaveProperty(k);
});
