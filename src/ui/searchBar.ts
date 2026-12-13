import type { AppState, Store } from '../state/store';
import { looksLikeCoordinates, parseCoordinates, type LatLng } from '../geo/coords';
import { findPlss, parsePlss, type Plss } from '../geo/plss';
import type { Result } from '../data/knownSites';
import { formatCoord } from '../geo/format';
import { searchPlaces, type Bounds, type Place } from '../geo/places';
import { addRecent, loadRecent } from './recent';
import { el, listItem } from './dom';
import { icon } from './icons';
import { frame } from './aug';

export type { LatLng };
/** Where to go: a point, plus the area to fit for a county, town or ZIP. */
export type Target = LatLng & { bounds?: Bounds };

export interface SearchDeps {
  places?: (text: string) => Promise<Result<Place[]>>;
  plss?: (p: Plss) => Promise<Result<{ lat: number; lng: number; label: string }>>;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}



/** Screen 2: places, ZIP codes, coordinates, Oklahoma section-township-range, and recent spots. */
export function mountSearchBar(root: HTMLElement, store: Store<AppState>, onGo: (p: Target) => void, deps: SearchDeps = {}): void {
  const plss = deps.plss ?? ((p: Plss) => findPlss(p));
  const places = deps.places ?? ((t: string) => searchPlaces(t));
  const storage = deps.storage;
  const input = el('input', {
    attrs: { type: 'search', placeholder: 'Place, ZIP, coordinates or section', 'aria-label': 'Search a place, ZIP code, coordinates or section-township-range', inputmode: 'text', autocomplete: 'off', enterkeyhint: 'go' },
  });
  const hint = el('div', { className: 'hint search-hint', attrs: { 'aria-live': 'polite' } });
  const recent = el('div', { className: 'recent panel', attrs: { role: 'list', 'aria-label': 'Recent spots' } });
  recent.hidden = true;

  const go = (p: Target, label: string) => {
    hint.textContent = '';
    recent.hidden = true;
    input.blur();
    addRecent({ label, lat: p.lat, lng: p.lng }, storage);
    onGo(p.bounds ? { lat: p.lat, lng: p.lng, bounds: p.bounds } : { lat: p.lat, lng: p.lng });
  };

  // mousedown fires before the input's blur hides the list, so pointer picks act there.
  // A click with detail 0 comes from Enter or Space on the focused row, with no mousedown.
  const pick = (b: HTMLElement, act: () => void) => {
    b.addEventListener('mousedown', (e) => { e.preventDefault(); act(); });
    b.addEventListener('click', (e) => { if ((e as MouseEvent).detail === 0) act(); });
  };

  // Several place matches: list them in the same panel as recent spots.
  const showPlaces = (list: Place[]) => {
    recent.replaceChildren(el('div', { className: 'cap', text: 'Places' }), ...list.map((p) => {
      const b = el('button', {}, el('span', { text: p.label }), el('span', { className: 'mono hint', text: p.kind }));
      b.style.minHeight = '44px';
      pick(b, () => go(p, p.label));
      return listItem(b);
    }));
    recent.hidden = false;
  };

  const showRecent = () => {
    const list = loadRecent(storage);
    if (input.value.trim() || !list.length) { recent.hidden = true; return; }
    recent.replaceChildren(el('div', { className: 'cap', text: 'Recent spots' }), ...list.map((r) => {
      const at = formatCoord(r.lat, r.lng, store.get().coordFormat, 4);
      // A spot typed as coordinates has them as its label already.
      const typed = r.label === formatCoord(r.lat, r.lng, 'dec', 4);
      const b = el('button', {}, el('span', { className: typed ? 'mono' : '', text: typed ? at : r.label }), typed ? '' : el('span', { className: 'mono hint', text: at }));
      b.style.minHeight = '44px';
      pick(b, () => go(r, r.label));
      return listItem(b);
    }));
    recent.hidden = false;
  };

  input.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const text = input.value.trim();
    const p = parseCoordinates(text);
    if (p) { go(p, formatCoord(p.lat, p.lng, 'dec', 4)); return; }
    // A coordinate pair that is not a usable position: say so, and never send it to the place search.
    if (looksLikeCoordinates(text)) { hint.textContent = (text.match(/\d+(?:\.\d+)?/g) ?? []).length === 2 ? 'Those coordinates are outside North America. Use latitude, longitude, such as 35.31, -94.57.' : 'Could not read those as coordinates. Use latitude, longitude, such as 35.31, -94.57.'; return; }
    const t = parsePlss(text);
    if (t) {
      hint.textContent = 'Looking up the section…';
      const r = await plss(t);
      if ('data' in r) go(r.data, r.data.label);
      else hint.textContent = r.error === 'not-found' ? 'No section found with that number in Oklahoma' : "Can't reach the land survey service. Try again.";
      return;
    }
    if (!text) return;
    hint.textContent = 'Looking up the place…';
    const r = await places(text);
    if (input.value.trim() !== text) return; // the query changed while waiting
    if (!('data' in r)) { hint.textContent = "Can't reach place search. Coordinates and sections still work."; return; }
    if (!r.data.length) { hint.textContent = 'No place found. Try a town, county or ZIP, or add the state.'; return; }
    if (r.data.length === 1) { go(r.data[0], r.data[0].label); return; }
    hint.textContent = '';
    showPlaces(r.data);
  });
  input.addEventListener('input', () => { hint.textContent = ''; showRecent(); });
  input.addEventListener('focus', showRecent);
  // The list closes when focus leaves the field and the list, not when Tab moves from one to the other.
  const leaving = (e: FocusEvent) => { const to = e.relatedTarget as Node | null; if (!to || (to !== input && !recent.contains(to))) recent.hidden = true; };
  input.addEventListener('blur', leaving);
  recent.addEventListener('focusout', leaving);
  recent.addEventListener('keydown', (e) => { if (e.key === 'Escape') { recent.hidden = true; input.focus(); } });
  root.append(frame(el('label', { className: 'panel search' }, icon('search'), input)), hint, recent);
}
