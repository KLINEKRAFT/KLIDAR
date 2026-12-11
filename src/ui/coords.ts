import type { AppState, Store } from '../state/store';
import { el } from './dom';
import { frame } from './aug';
import { scramble } from './scramble';
import { formatCoord } from '../geo/format';

export function formatLatLng(lat: number, lng: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)} ${ns}  ${Math.abs(lng).toFixed(4)} ${ew}`;
}

export function mountCoords(root: HTMLElement, store: Store<AppState>): void {
  const value = el('div', { className: 'mono coords-value' });
  const src = el('div', { className: 'cap coords-src', text: '3DEP · BEST AVAILABLE' });
  root.append(frame(el('div', { className: 'panel coords' }, value, src)));
  let shown = '';
  const render = (s: AppState) => {
    const next = formatCoord(s.center.lat, s.center.lng, s.coordFormat, 4);
    if (next === shown) return;
    shown = next;
    void scramble(value, next, { duration: 650 });
  };
  store.subscribe(render);
  render(store.get());
}
