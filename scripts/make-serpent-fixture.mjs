// Builds the offline Serpent Mound test fixture from public USGS 1 m elevation.
// Serpent Mound (Adams County, Ohio) is a National Historic Landmark and public park; its location is published.
import { fromUrl } from 'geotiff';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const BASE = 'https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/OH_Statewide_Phase3_2021_B21/TIFF/USGS_1M_17_';
const URLS = ['x28y433', 'x29y433'].map((t) => `${BASE}${t}_OH_Statewide_Phase3_2021_B21.tif`);
// Window covers the whole effigy, head to tail coil, UTM zone 17N.
const CX = 289620, CY = 4322440, W = 700, H = 700;
const x0 = CX - W / 2, y0 = CY + H / 2;

const out = new Float32Array(W * H).fill(NaN);
let res = 1;
for (const url of URLS) {
  const img = await (await fromUrl(url)).getImage();
  const [ox, oy] = img.getOrigin();
  const [rx] = img.getResolution();
  res = rx;
  const c0 = Math.max(0, Math.round((x0 - ox) / rx)), c1 = Math.min(img.getWidth(), Math.round((x0 + W - ox) / rx));
  const r0 = Math.max(0, Math.round((oy - y0) / rx)), r1 = Math.min(img.getHeight(), Math.round((oy - (y0 - H)) / rx));
  if (c1 <= c0 || r1 <= r0) { console.log('no overlap', url); continue; }
  const [band] = await img.readRasters({ window: [c0, r0, c1, r1] });
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
    const v = band[(r - r0) * (c1 - c0) + (c - c0)];
    const oc = Math.round(ox + c * rx - x0), or = Math.round(y0 - (oy - r * rx));
    if (v > -1e30 && oc >= 0 && oc < W && or >= 0 && or < H) out[or * W + oc] = v;
  }
  console.log('used', url, c1 - c0, 'x', r1 - r0);
}
let min = Infinity;
for (const v of out) if (!Number.isNaN(v) && v < min) min = v;
const q = new Int16Array(W * H);
for (let i = 0; i < q.length; i++) q[i] = Number.isNaN(out[i]) ? -32768 : Math.round((out[i] - min) * 100);
writeFileSync('tests/fixtures/serpent.bin.gz', gzipSync(Buffer.from(q.buffer)));
writeFileSync('tests/fixtures/serpent.json', JSON.stringify({
  w: W, h: H, cell: res, x0, y0, zone: 17, minM: min,
  source: 'USGS 3DEP 1 m DEM, OH Statewide Phase 3 2021 B21 (public domain)', tileUrls: URLS,
}, null, 2) + '\n');
console.log('min', min, 'nodata', out.filter(Number.isNaN).length);
