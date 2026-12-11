import type { AppState, Store } from '../state/store';
import { parseCoordinates, type LatLng } from '../geo/coords';
import { findPlss, parsePlss, type Plss } from '../geo/plss';
import type { Result } from '../data/knownSites';
import { formatCoord } from '../geo/format';
import { addRecent, loadRecent } from './recent';
import { el } from './dom';
import { icon } from './icons';
import { frame } from './aug';

export type { LatLng };

export interface SearchDeps {
  plss?: (p: Plss) => Promise<Result<{ lat: number; lng: number; label: string }>>;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

const HINT = 'Enter coordinates like 36.07, -95.08 or a section like S12 T19N R12E';

/** Screen 2: coordinates, Oklahoma section-township-range, and recent spots. */
export function mountSearchBar(root: HTMLElement, store: Store<AppState>, onGo: (p: LatLng) => void, deps: SearchDeps = {}): void {
  const plss = deps.plss ?? ((p: Plss) => findPlss(p));
  const storage = deps.storage;
  const input = el('input', {
    attrs: { type: 'search', placeholder: 'Coordinates or section', 'aria-label': 'Search coordinates or section-township-range', inputmode: 'text', autocomplete: 'off', enterkeyhint: 'go' },
  });
  const hint = el('div', { className: 'hint search-hint', attrs: { 'aria-live': 'polite' } });
  const recent = el('div', { className: 'recent panel', attrs: { role: 'list', 'aria-label': 'Recent spots' } });
  recent.hidden = true;

  const go = (p: LatLng, label: string) => {
    hint.textContent = '';
    recent.hidden = true;
    input.blur();
    addRecent({ label, lat: p.lat, lng: p.lng }, storage);
    onGo({ lat: p.lat, lng: p.lng });
  };

  const showRecent = () => {
    const list = loadRecent(storage);
    if (input.value.trim() || !list.length) { recent.hidden = true; return; }
    recent.replaceChildren(el('div', { className: 'cap', text: 'Recent spots' }), ...list.map((r) => {
      const b = el('button', { attrs: { role: 'listitem' } }, el('span', { text: r.label }), el('span', { className: 'mono hint', text: formatCoord(r.lat, r.lng, store.get().coordFormat, 4) }));
      b.style.minHeight = '44px';
      // mousedown fires before the input's blur hides the list.
      b.addEventListener('mousedown', (e) => { e.preventDefault(); go(r, r.label); });
      return b;
    }));
    recent.hidden = false;
  };

  input.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const text = input.value.trim();
    const p = parseCoordinates(text);
    if (p) { go(p, formatCoord(p.lat, p.lng, 'dec', 4)); return; }
    const t = parsePlss(text);
    if (!t) { hint.textContent = HINT; return; }
    hint.textContent = 'Looking up the section…';
    const r = await plss(t);
    if ('data' in r) go(r.data, r.data.label);
    else hint.textContent = r.error === 'not-found' ? 'No section found with that number in Oklahoma' : "Can't reach the land survey service. Try again.";
  });
  input.addEventListener('input', () => { hint.textContent = ''; showRecent(); });
  input.addEventListener('focus', showRecent);
  input.addEventListener('blur', () => { recent.hidden = true; });
  root.append(frame(el('label', { className: 'panel search' }, icon('search'), input)), hint, recent);
}
