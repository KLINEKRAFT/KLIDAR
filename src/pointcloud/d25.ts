// Which USGS 2025 lidar tiles a spot needs. Tiles are 2000 ft squares in NAD83(2011) Oklahoma North (blocks 1-4)
// or South (blocks 5-6), US survey feet. Works out of the committed coverage table: nothing is sent anywhere.
import { crsFromWkt } from './crs';
import { BLOCKS, TILE_FT, blockCrs, hasTile, type D25Tile } from './d25Index';
import { BOX_M } from './read';

/** The projection text written in a block 3 tile (Oklahoma North, ftUS, NAVD88 ftUS). */
export const WKT_NORTH = "COMPD_CS[\"NAD83(2011) / Oklahoma North (ftUS) + NAVD88 height (ftUS) - Geoid18\",PROJCS[\"NAD83(2011) / Oklahoma North (ftUS)\",GEOGCS[\"NAD83(2011)\",DATUM[\"NAD83 National Spatial Reference System 2011\",SPHEROID[\"GRS 1980\",6378137,298.257222101,AUTHORITY[\"EPSG\",\"7019\"]],AUTHORITY[\"EPSG\",\"1116\"]],PRIMEM[\"Greenwich\",0,AUTHORITY[\"EPSG\",\"8901\"]],UNIT[\"degree\",0.0174532925199433,AUTHORITY[\"EPSG\",\"9122\"]],AUTHORITY[\"EPSG\",\"6318\"]],PROJECTION[\"Lambert_Conformal_Conic_2SP\"],PARAMETER[\"standard_parallel_1\",36.76666666666667],PARAMETER[\"standard_parallel_2\",35.56666666666667],PARAMETER[\"latitude_of_origin\",35],PARAMETER[\"central_meridian\",-98],PARAMETER[\"false_easting\",1968500],PARAMETER[\"false_northing\",0],UNIT[\"US survey foot\",0.3048006096012192,AUTHORITY[\"EPSG\",\"9003\"]],AXIS[\"X\",EAST],AXIS[\"Y\",NORTH],AUTHORITY[\"EPSG\",\"6553\"]],VERT_CS[\"NAVD88 height (ftUS) - Geoid18\",VERT_DATUM[\"North American Vertical Datum 1988\",2005,AUTHORITY[\"EPSG\",\"5103\"]],UNIT[\"US survey foot\",0.3048006096012192,AUTHORITY[\"EPSG\",\"9003\"]],AXIS[\"Up\",UP],AUTHORITY[\"EPSG\",\"6360\"]]]";
/** The projection text written in a block 5 tile (Oklahoma South, ftUS, NAVD88 ftUS). */
export const WKT_SOUTH = "COMPD_CS[\"NAD83(2011) / Oklahoma South (ftUS) + NAVD88 height (ftUS) - Geoid18\",PROJCS[\"NAD83(2011) / Oklahoma South (ftUS)\",GEOGCS[\"NAD83(2011)\",DATUM[\"NAD83 National Spatial Reference System 2011\",SPHEROID[\"GRS 1980\",6378137,298.257222101,AUTHORITY[\"EPSG\",\"7019\"]],AUTHORITY[\"EPSG\",\"1116\"]],PRIMEM[\"Greenwich\",0,AUTHORITY[\"EPSG\",\"8901\"]],UNIT[\"degree\",0.0174532925199433,AUTHORITY[\"EPSG\",\"9122\"]],AUTHORITY[\"EPSG\",\"6318\"]],PROJECTION[\"Lambert_Conformal_Conic_2SP\"],PARAMETER[\"standard_parallel_1\",35.23333333333333],PARAMETER[\"standard_parallel_2\",33.93333333333333],PARAMETER[\"latitude_of_origin\",33.33333333333334],PARAMETER[\"central_meridian\",-98],PARAMETER[\"false_easting\",1968500],PARAMETER[\"false_northing\",0],UNIT[\"US survey foot\",0.3048006096012192,AUTHORITY[\"EPSG\",\"9003\"]],AXIS[\"X\",EAST],AXIS[\"Y\",NORTH],AUTHORITY[\"EPSG\",\"6555\"]],VERT_CS[\"NAVD88 height (ftUS) - Geoid18\",VERT_DATUM[\"North American Vertical Datum 1988\",2005,AUTHORITY[\"EPSG\",\"5103\"]],UNIT[\"US survey foot\",0.3048006096012192,AUTHORITY[\"EPSG\",\"9003\"]],AXIS[\"Up\",UP],AUTHORITY[\"EPSG\",\"6360\"]]]";

const SYSTEMS = [
  { wkt: WKT_NORTH, sample: [2748000, 282000] as [number, number], crs: 'north' as const },
  { wkt: WKT_SOUTH, sample: [1720000, 534000] as [number, number], crs: 'south' as const },
];

/** Published tiles that touch the square box around a spot, nearest the spot first. Empty where D25 does not reach. */
export function d25TilesFor(lat: number, lng: number, sizeM: number = BOX_M): D25Tile[] {
  const found: { tile: D25Tile; d: number }[] = [];
  for (const sys of SYSTEMS) {
    const crs = crsFromWkt(sys.wkt, sys.sample);
    if (!crs) continue;
    const [cx, cy] = crs.fromLngLat(lng, lat);
    const half = sizeM / 2 / crs.unitM;
    // The reader cuts its box square in the tile's own coordinates, so the tiles are those the same square touches.
    const xs = [cx - half, cx + half], ys = [cy - half, cy + half];
    const lo = (v: number[]) => Math.floor(Math.min(...v) / TILE_FT) * TILE_FT;
    const hi = (v: number[]) => Math.floor(Math.max(...v) / TILE_FT) * TILE_FT;
    for (let x = lo(xs); x <= hi(xs); x += TILE_FT) {
      for (let y = lo(ys); y <= hi(ys); y += TILE_FT) {
        const block = BLOCKS.find((b) => blockCrs(b) === sys.crs && hasTile({ block: b, x, y }));
        if (block !== undefined) found.push({ tile: { block, x, y }, d: Math.hypot(x + TILE_FT / 2 - cx, y + TILE_FT / 2 - cy) });
      }
    }
  }
  return found.sort((a, b) => a.d - b.d).map((f) => f.tile);
}
