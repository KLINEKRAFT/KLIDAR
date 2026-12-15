import { crsFromWkt } from '../../src/pointcloud/crs';

const UTM15 = 'PROJCS["WGS 84 / UTM zone 15N",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",0],PARAMETER["central_meridian",-93],PARAMETER["scale_factor",0.9996],PARAMETER["false_easting",500000],PARAMETER["false_northing",0],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","32615"]]';

const OKN_FT = 'PROJCS["NAD83 / Oklahoma North (ftUS)",GEOGCS["NAD83",DATUM["North_American_Datum_1983",SPHEROID["GRS 1980",6378137,298.257222101,AUTHORITY["EPSG","7019"]],AUTHORITY["EPSG","6269"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4269"]],PROJECTION["Lambert_Conformal_Conic_2SP"],PARAMETER["standard_parallel_1",36.76666666666667],PARAMETER["standard_parallel_2",35.56666666666667],PARAMETER["latitude_of_origin",35],PARAMETER["central_meridian",-98],PARAMETER["false_easting",1968500],PARAMETER["false_northing",0],UNIT["US survey foot",0.3048006096012192,AUTHORITY["EPSG","9003"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],AUTHORITY["EPSG","2267"]]';

const GEOG = 'GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]]';

const metres = (a: [number, number], b: [number, number]) => {
  const k = 111320;
  const dy = (a[1] - b[1]) * k;
  const dx = (a[0] - b[0]) * k * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(dx, dy);
};

test('UTM zone 15 in metres', () => {
  // Tulsa is in zone 15 (96 W is within 90..96 W)
  const crs = crsFromWkt(UTM15, [230000, 4000000])!;
  expect(crs).not.toBeNull();
  expect(crs.unitM).toBe(1);
  const [lng, lat] = crs.toLngLat(230000, 4000000);
  expect(lng).toBeGreaterThan(-96);
  expect(lng).toBeLessThan(-95);
  expect(lat).toBeGreaterThan(36);
  expect(lat).toBeLessThan(37);
  const back = crs.fromLngLat(lng, lat);
  expect(back[0]).toBeCloseTo(230000, 2);
  expect(back[1]).toBeCloseTo(4000000, 2);
  const rt = crs.toLngLat(...crs.fromLngLat(-95.99, 36.15));
  expect(Math.abs(rt[0] + 95.99)).toBeLessThan(1e-6);
  expect(Math.abs(rt[1] - 36.15)).toBeLessThan(1e-6);
});

test('Oklahoma North State Plane in US feet', () => {
  const crs = crsFromWkt(OKN_FT, [2500000, 300000])!;
  expect(crs).not.toBeNull();
  expect(crs.unitM).toBeCloseTo(0.3048006, 6);
  const ll = crs.toLngLat(2500000, 300000);
  expect(ll[0]).toBeGreaterThan(-99);
  expect(ll[0]).toBeLessThan(-94);
  expect(ll[1]).toBeGreaterThan(35);
  expect(ll[1]).toBeLessThan(37.5);
  const rt = crs.toLngLat(...crs.fromLngLat(-95.99, 36.15));
  expect(Math.abs(rt[0] + 95.99)).toBeLessThan(1e-6);
  expect(Math.abs(rt[1] - 36.15)).toBeLessThan(1e-6);
  const a = crs.toLngLat(2500000, 300000);
  const b = crs.toLngLat(2501000, 300000);
  expect(metres(a, b)).toBeCloseTo(304.8006, 0);
});

test('null, empty, garbage and geographic WKT return null', () => {
  expect(crsFromWkt(null, [0, 0])).toBeNull();
  expect(crsFromWkt('', [0, 0])).toBeNull();
  expect(crsFromWkt('   ', [0, 0])).toBeNull();
  expect(crsFromWkt('this is not a projection', [0, 0])).toBeNull();
  expect(crsFromWkt('PROJCS[', [0, 0])).toBeNull();
  expect(crsFromWkt(GEOG, [-95.99, 36.15])).toBeNull();
});

test('a projected result outside the globe returns null', () => {
  // coordinates far outside any zone project to nothing usable
  expect(crsFromWkt(UTM15, [1e9, 1e9])).toBeNull();
  expect(crsFromWkt(UTM15, [Number.NaN, 4000000])).toBeNull();
});

test('a local coordinate system is refused, never read as degrees', () => {
  const LOCAL = 'LOCAL_CS["Local grid",UNIT["metre",1]]';
  expect(crsFromWkt(LOCAL, [0, 0])).toBeNull();
  expect(crsFromWkt(LOCAL, [50, 50])).toBeNull();
});
