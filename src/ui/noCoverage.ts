import type { AppState, Store } from '../state/store';
import type { Result } from '../data/knownSites';
import { coverageNear, type Coverage } from '../elevation/coverage';
import { el, tapTarget } from './dom';
import { frame } from './aug';

export interface NoCoverageDeps {
  find?: (p: { lat: number; lng: number }) => Promise<Result<Coverage>>;
  flyTo?: (p: { lat: number; lng: number }) => void;
}

/** Screen 4: no 1 m lidar under the scan; show the coverage outline and offer the nearest coverage. */
export function mountNoCoverage(root: HTMLElement, store: Store<AppState>, deps: NoCoverageDeps = {}): void {
  const find = deps.find ?? ((p) => coverageNear(p));
  const flyTo = deps.flyTo ?? ((p) => window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { ...p, zoom: 15 } })));
  let shownFor: AppState['noCoverage'] = null;

  const render = (s: AppState) => {
    if (s.noCoverage === shownFor) return;
    shownFor = s.noCoverage;
    root.replaceChildren();
    if (!s.noCoverage) return;
    const at = s.noCoverage;
    const close = tapTarget(el('button', { className: 'outline cap', text: 'Close' }));
    close.addEventListener('click', () => store.set({ noCoverage: null }));
    const near = el('div', { className: 'acct-row' }, el('p', { className: 'hint', text: 'Looking for the nearest 1 m coverage…' }));
    const panel = frame(el('div', { className: 'panel no-cov', attrs: { role: 'dialog', 'aria-label': 'No lidar coverage here' } },
      el('div', { className: 'cap', text: 'No coverage' }),
      el('h2', { text: 'No 1 m lidar here yet' }),
      el('p', { className: 'hint', text: 'USGS has not published 1 m bare-earth data for this spot. Outlined tiles on the map have it.' }),
      near,
      el('div', { className: 'acct-row' }, close)));
    root.append(panel);
    void find(at).then((r) => {
      if (store.get().noCoverage !== at) return;
      if (!('data' in r)) { near.replaceChildren(el('p', { className: 'hint', text: "Can't reach the coverage index. Try again later." })); return; }
      store.set({ coverageBoxes: r.data.boxes });
      const n = r.data.nearest;
      if (!n) { near.replaceChildren(el('p', { className: 'hint', text: 'No 1 m coverage within about 300 km.' })); return; }
      const b = tapTarget(el('button', { className: 'accent cap', text: `Nearest coverage · ${n.km} km ${n.dir}` }));
      b.addEventListener('click', () => { store.set({ noCoverage: null }); flyTo({ lat: n.lat, lng: n.lng }); });
      near.replaceChildren(b);
    });
  };
  store.subscribe(render);
  render(store.get());
}
