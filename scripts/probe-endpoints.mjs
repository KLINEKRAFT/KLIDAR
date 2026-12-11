// Phase 0 probe: CORS, preflight with Range, and range support for KLIDAR data endpoints.
// Usage: node scripts/probe-endpoints.mjs > docs/endpoint-tests.md
const ORIGIN = 'https://klidar.vercel.app';
const key = process.env.NATIVE_LAND_KEY;

const endpoints = [
  ['3DEP ImageServer', 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer?f=json'],
  ['S1M bucket listing (prd-tnm)', 'https://prd-tnm.s3.amazonaws.com/?list-type=2&prefix=StagedProducts/Elevation/S1M/&max-keys=5'],
  ['USGS 1/3 arc-second COG (Tulsa)', 'https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/n37w096/USGS_13_n37w096.tif'],
  ['usgs-lidar-public EPT index', 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/'],
  ['NRCan HRDEM 1 m mosaic COG', 'https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/5_7-mosaic-1m-dtm.tif'],
  ['NHDPlus HR', 'https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer?f=json'],
  ['NAIP (APFO)', 'https://gis.apfo.usda.gov/arcgis/rest/services/NAIP/USDA_CONUS_PRIME/ImageServer?f=json'],
  ['NAIP (new FPAC host)', 'https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/?f=json'],
  ['SSURGO WMS', 'https://sdmdataaccess.nrcs.usda.gov/Spatial/SDM.wms?SERVICE=WMS&REQUEST=GetCapabilities'],
  ['Native Land territories', key ? `https://native-land.ca/api/polygons/geojson/territories?key=${key}` : null],
];

async function attempt(url, init) {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
    return { status: r.status, h: r.headers };
  } catch (e) {
    return { error: String(e.cause?.code || e.message) };
  }
}

const rows = [];
for (const [name, url] of endpoints) {
  if (!url) { rows.push([name, 'skipped', 'skipped', 'skipped', 'No NATIVE_LAND_KEY set']); continue; }
  const get = await attempt(url, { headers: { Origin: ORIGIN } });
  if (get.error || get.status === 403 && !get.h.get('access-control-allow-origin') && !get.h.get('server')) {
    rows.push([name, 'blocked', 'blocked', 'blocked', `Unreachable from build workspace (${get.error || get.status}); run from Vercel`]);
    continue;
  }
  const opt = await attempt(url, { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range' } });
  const rng = await attempt(url, { headers: { Origin: ORIGIN, Range: 'bytes=0-1023' } });
  const acao = get.h.get('access-control-allow-origin') || 'none';
  const pre = opt.error ? opt.error : `${opt.status}; allow-headers: ${opt.h.get('access-control-allow-headers') || 'none'}`;
  const rr = rng.error ? rng.error : `${rng.status}${rng.status === 206 ? ' (partial)' : ''}`;
  rows.push([name, `${get.status}; ACAO: ${acao}`, pre, rr, '']);
}

console.log('# KLIDAR endpoint tests\n');
console.log(`Run ${new Date().toISOString().slice(0, 10)} with Origin ${ORIGIN}.\n`);
console.log('| Endpoint | GET + CORS | Preflight with Range | Range request | Note |');
console.log('| --- | --- | --- | --- | --- |');
for (const r of rows) console.log(`| ${r.join(' | ')} |`);
