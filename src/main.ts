import './styles/base.css';
import { applyTheme, savedTheme } from './theme/apply';
import { createStore, initialState } from './state/store';

const store = createStore({ ...initialState(), theme: savedTheme() });
applyTheme(store.get().theme);
export { store };
