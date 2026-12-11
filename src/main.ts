import './styles/base.css';
import { applyTheme, savedTheme } from './theme/apply';
import { createStore, initialState } from './state/store';
import { createMap } from './map/map';
import { mountStatus } from './ui/status';
import { mountRail } from './ui/rail';
import { mountSearchBar } from './ui/searchBar';

const store = createStore({ ...initialState(), theme: savedTheme() });
applyTheme(store.get().theme);

const ui = document.getElementById('ui')!;
const statusRoot = document.createElement('div');
statusRoot.className = 'status-root';
ui.append(statusRoot);

const map = createMap(document.getElementById('map')!, store);
mountSearchBar(ui, store, p => map.flyTo({ center: [p.lng, p.lat], zoom: 16 }));
mountRail(ui, store);
window.addEventListener('klidar:north', () => map.easeTo({ bearing: 0, pitch: 0 }));
mountStatus(statusRoot, store);
