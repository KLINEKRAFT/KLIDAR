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
import { runScan } from './ui/scanPanel';
import { mountReticles } from './map/reticles';
import { mountKnownLayer } from './map/knownLayer';
import { mountSiteSheet } from './ui/siteSheet';
import { mountAccuracy } from './ui/accuracy';
import { defaultService, refreshSites } from './data/service';
import { getClient } from './data/supabase';
import { toKnownLatLng } from './data/knownSites';
import { mountRouter } from './sites/router';
import { mountSitesPages } from './sites/pages';
import { mountPublicLayer } from './sites/publicLayer';

const store = createStore({ ...initialState(), theme: savedTheme() });
applyTheme(store.get().theme);

const ui = document.getElementById('ui')!;
const statusRoot = document.createElement('div');
statusRoot.className = 'status-root';
ui.append(statusRoot);

const map = createMap(document.getElementById('map')!, store);
mountSearchBar(ui, store, p => map.flyTo({ center: [p.lng, p.lat], zoom: 16, speed: 2.4 }));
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
mountStatus(statusRoot, store);
const scanRoot = document.createElement('div');
ui.append(scanRoot);
window.addEventListener('klidar:scan', () => {
  const b = map.getBounds();
  void runScan(scanRoot, store, { bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()] }, { known: toKnownLatLng(store.get().knownSites) });
});
mountReticles(map, store, maplibregl.Marker);
mountKnownLayer(map, store, maplibregl.Marker);
mountSiteSheet(sheetRoot, store);
mountAccuracy(sheetRoot, store);

// Earthwork site profiles: loaded on first use, kept out of the start-up bundle.
const loadSites = () => import('./sites/registry').then((m) => m.registry());
const pagesRoot = document.createElement('div');
ui.append(pagesRoot);
mountSitesPages(pagesRoot, store, loadSites);
mountPublicLayer(map, store, maplibregl.Marker, loadSites);
window.addEventListener('klidar:flyto', (e) => {
  const d = (e as CustomEvent<{ lng: number; lat: number; zoom: number }>).detail;
  map.flyTo({ center: [d.lng, d.lat], zoom: d.zoom, speed: 2.4 });
});
mountRouter(store);
const sites = defaultService();
void refreshSites(store, sites);
getClient()?.auth.onAuthStateChange(() => void refreshSites(store, sites));
const bootRoot = document.createElement('div');
ui.append(bootRoot);
mountBoot(bootRoot, store, { fontsReady: document.fonts?.ready ?? Promise.resolve() });
