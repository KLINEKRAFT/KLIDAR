import type maplibregl from 'maplibre-gl';
import type { AppState, ContextLayer, Store } from '../state/store';
import { whenStyleReady } from './ready';

const NHD = 'https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer/export';
const TOPO = 'https://historical1.arcgis.com/arcgis/rest/services/USA_Historical_Topographic_Maps/ImageServer/exportImage';
const NAIP = 'https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer';
const SDM = 'https://sdmdataaccess.nrcs.usda.gov/Spatial/SDM.wms';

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

/** Raster tile URL for a context layer; MapLibre fills in the bbox. */
export function contextTileUrl(k: ContextLayer, topoYear: number): string {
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

// Bottom to top. Photo-like layers sit lowest; water lines stay readable on top.
const ORDER: ContextLayer[] = ['aerial', 'topo', 'soils', 'water'];
const OPACITY: Record<ContextLayer, number> = { aerial: 0.85, topo: 0.8, soils: 0.7, water: 0.9 };
/** Aerial follows the slider; the other layers keep a fixed look. */
const opacityOf = (k: ContextLayer, s: AppState) => (k === 'aerial' ? s.aerialOpacity / 100 : OPACITY[k]);
const id = (k: ContextLayer) => `ctx-${k}`;
const SWAP_DEBOUNCE_MS = 200;

/** Context raster layers from public map services, switched from Layers and the rail chips. */
export function mountContextLayers(map: maplibregl.Map, store: Store<AppState>, year: (lat: number, lng: number) => Promise<number | null> = naipYear): void {
  const shown: Partial<Record<ContextLayer, string>> = {};
  const shownOpacity: Partial<Record<ContextLayer, number>> = {};
  let yearSeq = 0;

  const lookUpYear = async () => {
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
      const url = s.context[k] ? contextTileUrl(k, s.topoYear) : undefined;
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
  map.on('moveend', () => { if (store.get().context.aerial) void lookUpYear(); });
  store.subscribe(render);
  render();
}
