// Builds the offline Spiro test fixture from public USGS 1 m elevation.
// Spiro Mounds (34LF40) is a public state park; its location is published.
import { fromUrl } from 'geotiff';
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const URL = 'https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/OK_North_Corridor_B4_2017/TIFF/USGS_one_meter_x35y391_OK_North_Corridor_B4_2017.tif';
// Window covers the plaza, Brown Mound and Craig Mound.
const CX = 357152, CY = 3908841, W = 1100, H = 800;

const tiff = await fromUrl(URL);
const img = await tiff.getImage();
const [ox, oy] = img.getOrigin();
const [rx, ry] = img.getResolution();
const x0 = CX - W / 2, y0 = CY + H / 2;
const col = Math.round((x0 - ox) / rx), row = Math.round((y0 - oy) / ry);
const [band] = await img.readRasters({ window: [col, row, col + W, row + H] });
let min = Infinity;
for (const v of band) if (v > -1e30 && v < min) min = v;
const out = new Int16Array(W * H);
for (let i = 0; i < band.length; i++) out[i] = band[i] > -1e30 ? Math.round((band[i] - min) * 100) : -32768;
const gz = gzipSync(Buffer.from(out.buffer));
writeFileSync('tests/fixtures/spiro.bin.gz', gz);
writeFileSync('tests/fixtures/spiro.json', JSON.stringify({
  w: W, h: H, cell: rx, x0: ox + col * rx, y0: oy + row * ry, zone: 15, minM: min,
  source: 'USGS 3DEP 1 m DEM, OK North Corridor B4 2017 (public domain)', tileUrl: URL,
}, null, 2) + '\n');
console.log('bytes', gz.length, 'min', min, 'res', rx, ry);
