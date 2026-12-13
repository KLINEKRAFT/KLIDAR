import { parseImport, precisionM } from '../../src/data/importSites';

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
