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
import { SAMPLE_CANDIDATES } from './data/sampleCandidates';

const store = createStore({ ...initialState(), theme: savedTheme(), candidates: SAMPLE_CANDIDATES });
applyTheme(store.get().theme);

const ui = document.getElementById('ui')!;
const statusRoot = document.createElement('div');
statusRoot.className = 'status-root';
ui.append(statusRoot);

const map = createMap(document.getElementById('map')!, store);
mountSearchBar(ui, store, p => map.flyTo({ center: [p.lng, p.lat], zoom: 16, speed: 2.4 }));
mountRail(ui, store);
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
