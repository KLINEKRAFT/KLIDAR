import './styles/base.css';
import { applyTheme, savedTheme } from './theme/apply';
import { createStore, initialState } from './state/store';
import { createMap } from './map/map';
import { mountStatus } from './ui/status';

const store = createStore({ ...initialState(), theme: savedTheme() });
applyTheme(store.get().theme);

const ui = document.getElementById('ui')!;
const statusRoot = document.createElement('div');
statusRoot.className = 'status-root';
ui.append(statusRoot);

createMap(document.getElementById('map')!, store);
mountStatus(statusRoot, store);
