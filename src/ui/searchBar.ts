import type { AppState, Store } from '../state/store';
import { el } from './dom';
import { icon } from './icons';

export interface LatLng { lat: number; lng: number }

export function mountSearchBar(root: HTMLElement, _store: Store<AppState>, _onGo: (p: LatLng) => void): void {
  const input = el('input', {
    attrs: { type: 'search', placeholder: 'Places or coordinates', 'aria-label': 'Search places or coordinates', inputmode: 'text', autocomplete: 'off' },
  });
  const bar = el('label', { className: 'panel search' }, icon('search'), input);
  root.append(bar);
}
