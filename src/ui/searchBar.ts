import type { AppState, Store } from '../state/store';
import { parseCoordinates, type LatLng } from '../geo/coords';
import { el } from './dom';
import { icon } from './icons';
import { frame } from './aug';

export type { LatLng };

export function mountSearchBar(root: HTMLElement, _store: Store<AppState>, onGo: (p: LatLng) => void): void {
  const input = el('input', {
    attrs: { type: 'search', placeholder: 'Places or coordinates', 'aria-label': 'Search places or coordinates', inputmode: 'text', autocomplete: 'off', enterkeyhint: 'go' },
  });
  const hint = el('div', { className: 'hint search-hint', attrs: { 'aria-live': 'polite' } });
  input.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const p = parseCoordinates(input.value);
    if (!p) {
      hint.textContent = 'Enter coordinates like 36.07, -95.08';
      return;
    }
    hint.textContent = '';
    input.blur();
    onGo(p);
  });
  input.addEventListener('input', () => { hint.textContent = ''; });
  root.append(frame(el('label', { className: 'panel search' }, icon('search'), input)), hint);
}
