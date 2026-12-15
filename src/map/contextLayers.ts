import type maplibregl from 'maplibre-gl';
import type { AppState, ContextLayer, Store } from '../state/store';
import { whenStyleReady } from './ready';

const NHD = 'https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer/export';
const TOPO = 'https://historical1.arcgis.com/arcgis/rest/services/USA_Historical_Topographic_Maps/ImageServer/exportImage';
// Keep in step with AERIAL_SERVICE in mcp/aerial.ts (the connector's report aerial).
const NAIP = 'https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer';
const SDM = 'https://sdmdataaccess.nrcs.usda.gov/Spatial/SDM.wms';
const PC_DATA = 'https://planetarycomputer.microsoft.com/api/data/v1';

/**
 * NAIP years that can be picked besides the newest. The FPAC service above holds only the newest
 * photos, so a picked year comes from Microsoft Planetary Computer's NAIP collection, where
 * Oklahoma 2023 is 0.3 m (the 2025 photos are 0.6 m). gsd is the ground pixel size in metres.
 */
export const NAIP_PICKS: readonly { year: number; gsd: number }[] = [{ year: 2023, gsd: 0.3 }];

/** Earliest and latest USGS topo editions. */
export const TOPO_YEARS = [1884, 2006] as const;

/** Source line for each context layer in Layers. */
export const CONTEXT_SOURCES: Record<ContextLayer, string> = {
  water: 'USGS NHDPlus HR',
  topo: 'USGS topo maps via Esri',
  aerial: 'USDA NAIP',
  soils: 'USDA SSURGO',
};

const esri = '{bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&f=image';

/** Raster tile URL for a context layer; MapLibre fills in the bbox (or z/x/y for a NAIP mosaic). */
export function contextTileUrl(k: ContextLayer, topoYear: number, naipMosaic: string | null = null): string {
  switch (k) {
    case 'water':
      // Network and non-network flowlines, areas and waterbodies.
      return `${NHD}?bbox=${esri}&format=png32&transparent=true&layers=show:3,4,8,9`;
    case 'topo': {
      const rule = JSON.stringify({
        mosaicMethod: 'esriMosaicAttribute', sortField: 'DateCurrent', sortValue: String(topoYear), ascending: true,
        where: `DateCurrent <= ${topoYear} AND Map_Scale <= 125000`,
      });
      return `${TOPO}?bbox=${esri}&format=jpgpng&mosaicRule=${encodeURIComponent(rule)}`;
    }
    case 'aerial':
      if (naipMosaic) return `${PC_DATA}/mosaic/${naipMosaic}/tiles/WebMercatorQuad/{z}/{x}/{y}?assets=image&asset_bidx=${encodeURIComponent('image|1,2,3')}&format=jpeg`;
      return `${NAIP}/exportImage?bbox=${esri}&format=jpgpng`;
    case 'soils':
      return `${SDM}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=mapunitpoly&STYLES=&SRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/png&TRANSPARENT=true`;
  }
}

/** Newest NAIP photo year at a point, or null. Never throws. */
export async function naipYear(lat: number, lng: number, fetcher: typeof fetch = fetch): Promise<number | null> {
  const q = new URLSearchParams({
    where: 'Category=1', geometry: JSON.stringify({ x: lng, y: lat, spatialReference: { wkid: 4326 } }),
    geometryType: 'esriGeometryPoint', spatialRel: 'esriSpatialRelIntersects', outFields: 'year_ts',
    orderByFields: 'year_ts DESC', returnGeometry: 'false', resultRecordCount: '1', f: 'json',
  });
  try {
    const res = await fetcher(`${NAIP}/query?${q}`);
    if (!res.ok) return null;
    const y = ((await res.json()) as { features?: { attributes?: { year_ts?: number | null } }[] }).features?.[0]?.attributes?.year_ts;
    return typeof y === 'number' ? y : null;
  } catch {
    return null;
  }
}

/**
 * Registers a search for one NAIP year with Planetary Computer and returns its mosaic id, or null.
 * The id is made per request and expires, so it is registered while the app runs rather than saved.
 * Never throws.
 */
export async function registerNaipYear(year: number, fetcher: typeof fetch = fetch): Promise<string | null> {
  try {
    const res = await fetcher(`${PC_DATA}/mosaic/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ collections: ['naip'], datetime: `${year}-01-01T00:00:00Z/${year}-12-31T23:59:59Z` }),
    });
    if (!res.ok) return null;
    const id = ((await res.json()) as { searchid?: unknown }).searchid;
    return typeof id === 'string' && id ? id : null;
  } catch {
    return null;
  }
}

// Bottom to top. Photo-like layers sit lowest; water lines stay readable on top.
const ORDER: ContextLayer[] = ['aerial', 'topo', 'soils', 'water'];
const OPACITY: Record<ContextLayer, number> = { aerial: 0.85, topo: 0.8, soils: 0.7, water: 0.9 };
/** Aerial follows the slider; the other layers keep a fixed look. */
const opacityOf = (k: ContextLayer, s: AppState) => (k === 'aerial' ? s.aerialOpacity / 100 : OPACITY[k]);
const id = (k: ContextLayer) => `ctx-${k}`;
const SWAP_DEBOUNCE_MS = 200;
/** A mosaic id is registered again after this long, well inside the day or so it appears to last. */
const MOSAIC_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** After a failed registration, wait this long before asking again. */
const MOSAIC_RETRY_MS = 30 * 1000;

/** Context raster layers from public map services, switched from Layers and the rail chips. */
export function mountContextLayers(
  map: maplibregl.Map, store: Store<AppState>,
  year: (lat: number, lng: number) => Promise<number | null> = naipYear,
  register: (year: number) => Promise<string | null> = registerNaipYear,
): void {
  const shown: Partial<Record<ContextLayer, string>> = {};
  const shownOpacity: Partial<Record<ContextLayer, number>> = {};
  let yearSeq = 0;

  // Mosaic ids for picked NAIP years. A stale id keeps drawing while a new one is fetched.
  const mosaics = new Map<number, { id: string; at: number }>();
  const asking = new Set<number>();
  const failedAt = new Map<number, number>();
  const mosaicFor = (y: number): string | null => {
    const have = mosaics.get(y);
    const fresh = have && Date.now() - have.at < MOSAIC_MAX_AGE_MS;
    const cooling = Date.now() - (failedAt.get(y) ?? -Infinity) < MOSAIC_RETRY_MS;
    if (!fresh && !asking.has(y) && !cooling) {
      asking.add(y);
      void register(y).then((id) => {
        asking.delete(y);
        if (id) {
          failedAt.delete(y);
          mosaics.set(y, { id, at: Date.now() });
          if (store.get().aerialPickStatus !== 'ok') store.set({ aerialPickStatus: 'ok' });
          else render();
        } else {
          failedAt.set(y, Date.now());
          if (!have && store.get().aerialPick === y) store.set({ aerialPickStatus: 'unavailable' });
        }
      });
    }
    return have?.id ?? null;
  };

  const lookUpYear = async () => {
    if (store.get().aerialPick !== null) return;
    const mine = ++yearSeq;
    const c = map.getCenter();
    const y = await year(c.lat, c.lng);
    if (mine === yearSeq && store.get().context.aerial && y !== store.get().aerialYear) store.set({ aerialYear: y });
  };

  const beforeId = (k: ContextLayer): string | undefined => {
    for (const above of ORDER.slice(ORDER.indexOf(k) + 1)) if (map.getLayer(id(above))) return id(above);
    // Below vector outlines and the computed view's neighbours: the first layer above the rasters.
    const layers = (map as { getStyle?: () => { layers?: { id: string; type: string }[] } }).getStyle?.()?.layers ?? [];
    return layers.find((l) => l.type !== 'raster' && l.type !== 'background')?.id;
  };

  // A layer that is already showing gets new tiles (the topo year slider) only once the
  // value settles; switching a layer on or off is immediate.
  let swapTimer: ReturnType<typeof setTimeout> | null = null;
  const apply = (s: AppState, settled = false) => {
    for (const k of ORDER) {
      let url: string | undefined;
      if (!s.context[k]) url = undefined;
      else if (k === 'aerial' && s.aerialPick !== null) {
        const id = mosaicFor(s.aerialPick);
        // No id yet (or the service is not answering): leave whatever is on screen as it is.
        if (!id) continue;
        url = contextTileUrl(k, s.topoYear, id);
      } else url = contextTileUrl(k, s.topoYear);
      if (url === shown[k]) {
        const o = opacityOf(k, s);
        if (url && shownOpacity[k] !== o) { shownOpacity[k] = o; if (map.getLayer(id(k))) map.setPaintProperty(id(k), 'raster-opacity', o); }
        continue;
      }
      if (url && shown[k] && !settled) {
        if (swapTimer) clearTimeout(swapTimer);
        swapTimer = setTimeout(() => { swapTimer = null; whenStyleReady(map, () => apply(store.get(), true)); }, SWAP_DEBOUNCE_MS);
        continue;
      }
      if (map.getLayer(id(k))) map.removeLayer(id(k));
      if (map.getSource(id(k))) map.removeSource(id(k));
      shown[k] = url;
      shownOpacity[k] = url ? opacityOf(k, s) : undefined;
      if (!url) continue;
      map.addSource(id(k), { type: 'raster', tiles: [url], tileSize: 256, maxzoom: 19 });
      map.addLayer({ id: id(k), type: 'raster', source: id(k), paint: { 'raster-opacity': opacityOf(k, s) } }, beforeId(k));
      if (k === 'aerial') void lookUpYear();
    }
  };

  const render = () => whenStyleReady(map, () => apply(store.get()));
  map.on('moveend', () => {
    const s = store.get();
    if (!s.context.aerial) return;
    if (s.aerialPick !== null) mosaicFor(s.aerialPick);
    else void lookUpYear();
  });
  store.subscribe(render);
  render();
}
