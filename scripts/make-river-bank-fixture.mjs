// Builds an offline test fixture of a river bank from public USGS 1 m elevation: ordinary ground, no known
// site, used to check that a long wavy bank beside open water is not reported as an effigy.
// Missouri River bluffs near 38.697, -91.501 (UTM zone 15N). The tile is found through the USGS index.
import { fromUrl } from 'geotiff';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const CX = 630460, CY = 4284300, W = 500, H = 400;
const x0 = CX - W / 2, y0 = CY + H / 2;
const index = await (await fetch('https://tnmaccess.nationalmap.gov/api/v1/products?datasets=Digital%20Elevation%20Model%20(DEM)%201%20meter&bbox=-91.5030,38.6950,-91.4990,38.6990&prodFormats=GeoTIFF&max=5')).json();
const URLS = index.items.map((i) => i.downloadURL).slice(0, 1); // the newest survey only
if (!URLS.length) throw new Error('no tile');
const out = new Float32Array(W * H).fill(NaN);
let res = 1;
for (const url of URLS) {
  const img = await (await fromUrl(url)).getImage();
  const [ox, oy] = img.getOrigin();
  const [rx] = img.getResolution();
  res = rx;
  const c0 = Math.max(0, Math.round((x0 - ox) / rx)), c1 = Math.min(img.getWidth(), Math.round((x0 + W - ox) / rx));
  const r0 = Math.max(0, Math.round((oy - y0) / rx)), r1 = Math.min(img.getHeight(), Math.round((oy - (y0 - H)) / rx));
  if (c1 <= c0 || r1 <= r0) continue;
  const [band] = await img.readRasters({ window: [c0, r0, c1, r1] });
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) {
    const v = band[(r - r0) * (c1 - c0) + (c - c0)];
    const oc = Math.round(ox + c * rx - x0), or = Math.round(y0 - (oy - r * rx));
    if (v > -1e30 && oc >= 0 && oc < W && or >= 0 && or < H) out[or * W + oc] = v;
  }
  console.log('used', url);
}
let min = Infinity;
for (const v of out) if (!Number.isNaN(v) && v < min) min = v;
const q = new Int16Array(W * H);
for (let i = 0; i < q.length; i++) q[i] = Number.isNaN(out[i]) ? -32768 : Math.round((out[i] - min) * 100);
writeFileSync('tests/fixtures/river-bank.bin.gz', gzipSync(Buffer.from(q.buffer)));
writeFileSync('tests/fixtures/river-bank.json', JSON.stringify({
  w: W, h: H, cell: res, x0, y0, zone: 15, minM: min,
  source: 'USGS 3DEP 1 m DEM (public domain)', tileUrls: URLS,
}, null, 2) + '\n');
console.log('min', min, 'nodata', out.filter(Number.isNaN).length);
