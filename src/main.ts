import 'augmented-ui/augmented-ui.min.css';
import maplibregl from 'maplibre-gl';
import './styles/base.css';
import { applyTheme, savedTheme } from './theme/apply';
import { createStore, initialState } from './state/store';
import { createMap } from './map/map';
import { mountStatus } from './ui/status';
import { mountRail } from './ui/rail';
import { mountSearchBar } from './ui/searchBar';
import { mountDock } from './ui/dock';
import { mountToast } from './ui/toast';
import { mountLayersSheet } from './ui/layersSheet';
import { mountSettings } from './ui/settings';
import { mountCoords } from './ui/coords';
import { mountBoot } from './ui/boot';
import { mountBackgroundInert } from './ui/inert';
import { runScan } from './ui/scanPanel';
import { mountReticles } from './map/reticles';
import { mountKnownLayer } from './map/knownLayer';
import { mountSiteSheet } from './ui/siteSheet';
import { mountPressSheet, mountPressPreview } from './ui/pressSheet';
import { mountAccuracy } from './ui/accuracy';
import { defaultService, refreshSites } from './data/service';
import { getClient } from './data/supabase';
import { toKnownLatLng } from './data/knownSites';
import { mountRouter } from './sites/router';
import { mountSitesPages } from './sites/pages';
import { mountPublicLayer } from './sites/publicLayer';
import { afterScan, refreshFinds } from './notebook/sync';
import { mountFindSheet } from './notebook/findSheet';
import { mountNotebookPage } from './notebook/notebookPage';
import { mountKnownSitesPage } from './sites/knownPage';
import { mountPointsPage } from './pointcloud/page';
import { mountFindsLayer } from './notebook/findsLayer';
import { snapshotFind } from './notebook/snapshot';
import { mountExportSheet } from './notebook/exportSheet';
import { defaultFinds } from './ui/dock';
import { windowForView } from './elevation/window';
import { filterDismissed } from './scan/dismissed';
import { loadPrefs } from './state/prefs';
import { mountLawsSheet } from './ui/lawsSheet';
import { mountNoCoverage } from './ui/noCoverage';
import { mountCoverageLayer } from './map/coverageLayer';
import { mountCandidateSheet } from './ui/candidateSheet';
import { mountComputedLayer } from './map/computedLayer';
import { mountContextLayers } from './map/contextLayers';
import { mountOwnCloudLayer } from './map/ownCloudLayer';
import { mountMapControls } from './map/controls';
import { mountShortcuts } from './ui/shortcuts';
import { mountWellsLayer } from './map/wellsLayer';
import { mountTerritoryLayer } from './map/territoryLayer';
import { requestRender } from './scan/client';
import { mountHuntsPage } from './hunt/huntsPage';
import { mountHuntDraw } from './hunt/drawArea';
import { mountProfileTool } from './profile/profileTool';
import { mountGps } from './field/gps';
import { mountPositionLayer } from './field/positionLayer';
import { mountOfflineSheet } from './offline/offlineSheet';
import { registerServiceWorker } from './offline/register';
import { mountFill } from './ui/fill';

const prefs = loadPrefs();
const store = createStore({ ...initialState(), theme: savedTheme(), coordFormat: prefs.coordFormat, sensitivity: prefs.sensitivity, aerialOpacity: prefs.aerialOpacity });
applyTheme(store.get().theme);

mountFill();
const ui = document.getElementById('ui')!;
const statusRoot = document.createElement('div');
statusRoot.className = 'status-root';
ui.append(statusRoot);

const map = createMap(document.getElementById('map')!, store);
// Searches and place links jump straight there: a fly animation asks for lidar
// at every zoom on the way, and those requests queue ahead of the destination's.
mountSearchBar(ui, store, (p) => {
  if (p.bounds) map.fitBounds([[p.bounds[0], p.bounds[1]], [p.bounds[2], p.bounds[3]]], { padding: 48, maxZoom: 16, animate: false });
  else map.jumpTo({ center: [p.lng, p.lat], zoom: 16 });
});
mountRail(ui, store);
mountCoords(ui, store);
const dockRoot = document.createElement('div');
ui.append(dockRoot);
mountDock(dockRoot, store);
const toastRoot = document.createElement('div');
ui.append(toastRoot);
mountToast(toastRoot);
const sheetRoot = document.createElement('div');
ui.append(sheetRoot);
mountLayersSheet(sheetRoot, store);
mountSettings(sheetRoot, store);
window.addEventListener('klidar:north', () => map.easeTo({ bearing: 0, pitch: 0 }));
mountMapControls(map);
mountShortcuts(store);
mountStatus(statusRoot, store);
const scanRoot = document.createElement('div');
ui.append(scanRoot);
window.addEventListener('klidar:scan', () => {
  const b = map.getBounds();
  const bounds: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  void runScan(scanRoot, store, { bounds }, { known: toKnownLatLng(store.get().knownSites), onResults: (c) => afterScan(store, defaultFinds(), c, windowForView(bounds), filterDismissed) });
});
mountReticles(map, store, maplibregl.Marker);
mountKnownLayer(map, store, maplibregl.Marker);
mountSiteSheet(sheetRoot, store);
mountPressSheet(sheetRoot, store, (b) => map.fitBounds(b, { padding: { top: 120, bottom: 140, left: 24, right: 80 }, duration: 600 }));
mountPressPreview(map, store);
mountAccuracy(sheetRoot, store);

// Earthwork site profiles: loaded on first use, kept out of the start-up bundle.
const loadSites = () => import('./sites/registry').then((m) => m.registry());
const pagesRoot = document.createElement('div');
ui.append(pagesRoot);
mountSitesPages(pagesRoot, store, loadSites);
mountPublicLayer(map, store, maplibregl.Marker, loadSites);
window.addEventListener('klidar:flyto', (e) => {
  const d = (e as CustomEvent<{ lng: number; lat: number; zoom: number }>).detail;
  map.jumpTo({ center: [d.lng, d.lat], zoom: d.zoom });
});
window.addEventListener('klidar:fitbounds', (e) => {
  const [w, s, ea, n] = (e as CustomEvent<{ bounds: [number, number, number, number] }>).detail.bounds;
  map.fitBounds([[w, s], [ea, n]], { padding: 60, maxZoom: 17 });
});
mountNotebookPage(pagesRoot, store);
mountKnownSitesPage(pagesRoot, store);
mountPointsPage(pagesRoot, store);
mountHuntsPage(pagesRoot, store);
mountFindSheet(sheetRoot, store);
mountExportSheet(sheetRoot, store);
mountCandidateSheet(sheetRoot, store);
mountComputedLayer(map, store, (b, p, o) => requestRender(b, p, undefined, o));
mountContextLayers(map, store);
mountOwnCloudLayer(map, store);
mountWellsLayer(map, store);
mountTerritoryLayer(map, store);
mountLawsSheet(sheetRoot, store);
// Field mode: location (memory only) and offline areas.
mountGps(store);
mountPositionLayer(map, store, maplibregl.Marker);
mountOfflineSheet(sheetRoot, store, {
  getView: () => {
    const b = map.getBounds();
    return { bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], zoom: map.getZoom() };
  },
});
registerServiceWorker();
const noCovRoot = document.createElement('div');
ui.append(noCovRoot);
mountNoCoverage(noCovRoot, store);
mountCoverageLayer(map, store);
window.addEventListener('klidar:reload-tiles', () => {
  // Re-setting a raster source's tiles drops its loaded tiles and fetches them again.
  for (const id of Object.keys(map.getStyle()?.sources ?? {})) {
    const src = map.getSource(id) as { tiles?: string[]; setTiles?: (t: string[]) => void } | undefined;
    if (src?.tiles && src.setTiles) src.setTiles([...src.tiles]);
  }
});
mountFindsLayer(map, store, maplibregl.Marker);
const drawRoot = document.createElement('div');
ui.append(drawRoot);
mountHuntDraw(drawRoot, map, store);
mountProfileTool(drawRoot, sheetRoot, map, store);
window.addEventListener('klidar:snapshot', (e) => { void snapshotFind(map, store, defaultFinds(), (e as CustomEvent<string>).detail); });
mountRouter(store);
const sites = defaultService();
void refreshSites(store, sites).then(() => refreshFinds(store, defaultFinds()));
getClient()?.auth.onAuthStateChange(() => { void refreshSites(store, sites).then(() => refreshFinds(store, defaultFinds())); });
const bootRoot = document.createElement('div');
ui.append(bootRoot);
mountBoot(bootRoot, store, { fontsReady: document.fonts?.ready ?? Promise.resolve() });
// What a page or sheet covers is taken out of reach of Tab and screen readers.
mountBackgroundInert(store, document.getElementById('map')!, ui, [pagesRoot, sheetRoot, toastRoot, bootRoot]);
