import type { AppState, ContextLayer, Store } from '../state/store';
import { el, tapTarget } from './dom';
import { icon } from './icons';
import { frame } from './aug';
import { CHIPS_TOP, RAIL_GAP, RAIL_TOP } from './layout';
import { startGps, stopGps } from '../field/gps';
import { showToast } from './toast';
import { setAerialOpacity } from '../map/aerialOpacity';

function viewLabel(s: AppState): string {
  if (s.view === 'relief') return `Relief ${s.reliefScale}m`;
  if (s.view === 'sky') return 'Sky view';
  if (s.view === 'open') return 'Openness';
  if (s.view === 'contours') return 'Contours 0.25m';
  return s.view === 'slope' ? 'Slope' : 'Hillshade';
}

export function mountRail(root: HTMLElement, store: Store<AppState>): void {
  const btn = (label: string, name: string, onTap: () => void) => {
    const b = frame(el('button', { className: 'panel btn', attrs: { 'aria-label': label, title: label } }, icon(name)));
    b.addEventListener('click', onTap);
    return tapTarget(b);
  };

  const menu = btn('Menu', 'menu', () => store.set({ sheet: 'settings' }));
  menu.classList.add('menu-btn');

  // The visible chip is 32px tall; the button around it keeps a 44px tap area.
  const active = el('span', { className: 'chip accent cap' });
  const activeBtn = tapTarget(el('button', { className: 'chip-hit', attrs: { 'aria-label': 'Terrain view' } }, active));
  activeBtn.addEventListener('click', () => store.set({ sheet: 'layers' }));
  // Context toggles: outlined when off, a brighter hairline and text when on.
  const toggle = (k: ContextLayer, label: string) => {
    const chip = el('span', { className: 'chip outline cap' });
    const b = tapTarget(el('button', { className: 'chip-hit', attrs: { 'aria-label': label, 'aria-pressed': 'false' } }, chip));
    b.addEventListener('click', () => { const s = store.get(); store.set({ context: { ...s.context, [k]: !s.context[k] } }); });
    return { b, chip };
  };
  const water = toggle('water', 'Water');
  const topo = toggle('topo', 'Historic topo');
  const chips = el('div', { className: 'chips', style: { top: `calc(var(--safe-top) + ${CHIPS_TOP}px)` } }, activeBtn, water.b, topo.b);

  // My location: a plain on/off toggle.
  const locate = btn('My location', 'locate', () => {
    if (store.get().gps.on) { stopGps(store); return; }
    void startGps(store);
  });
  locate.setAttribute('aria-pressed', 'false');
  let lastStatus = store.get().gps.status;

  const rail = el(
    'div',
    { className: 'rail', style: { top: `calc(var(--safe-top) + ${RAIL_TOP}px)`, gap: `${RAIL_GAP}px` } },
    btn('Layers', 'layers', () => store.set({ sheet: 'layers' })),
    btn('Compass', 'compass', () => window.dispatchEvent(new CustomEvent('klidar:north'))),
    locate,
    btn('Profile', 'profile', () => store.set({ profile: { a: null, b: null }, huntDraw: null, sheet: 'none', page: { name: 'map' } })),
    btn('Sites', 'book', () => store.set({ page: { name: 'sites' } })),
    btn('3D view', 'box', () => { const c = store.get().center; store.set({ page: { name: 'points', lat: c.lat, lng: c.lng, label: 'Map centre' } }); }),
  );

  // Desktop only (shown by CSS): zoom buttons under the rail. They are separate from the rail so the phone layout is untouched.
  const zoom = el('div', { className: 'zoom-ctl', style: { top: `calc(var(--safe-top) + ${RAIL_TOP}px)`, gap: `${RAIL_GAP}px` } },
    btn('Zoom in', 'plus', () => window.dispatchEvent(new CustomEvent('klidar:zoom', { detail: 1 }))),
    btn('Zoom out', 'minus', () => window.dispatchEvent(new CustomEvent('klidar:zoom', { detail: -1 }))),
  );

  // Desktop only, under the zoom buttons: the aerial slider, so the satellite view is one drag away. 0 turns it off.
  const aerialInput = el('input', { attrs: { type: 'range', min: '0', max: '100', step: '1', 'aria-label': 'Aerial opacity' } });
  aerialInput.addEventListener('input', () => setAerialOpacity(store, Math.round(Number(aerialInput.value))));
  const aerialRead = el('span', { className: 'mono readout' });
  const aerial = frame(el('div', { className: 'panel aerial-ctl', style: { top: `calc(var(--safe-top) + ${RAIL_TOP + 112}px)` } },
    el('div', { className: 'row-head' }, el('span', { className: 'cap', text: 'Aerial' }), aerialRead), aerialInput));

  root.append(menu, chips, rail, zoom, aerial);
  const render = (s: AppState) => {
    locate.setAttribute('aria-pressed', String(s.gps.on));
    locate.classList.toggle('on', s.gps.on);
    if (s.gps.status !== lastStatus) {
      if (s.gps.status === 'denied') showToast('Location is blocked in Safari settings');
      if (s.gps.status === 'unavailable') showToast('No GPS fix yet. Try open sky.');
      lastStatus = s.gps.status;
    }
    const shown = s.context.aerial ? s.aerialOpacity : 0;
    if (Number(aerialInput.value) !== shown) aerialInput.value = String(shown);
    aerialRead.textContent = `${shown}%`;
    active.textContent = viewLabel(s);
    // The spoken name starts with the words on the chip (WCAG 2.5.3 Label in Name).
    activeBtn.setAttribute('aria-label', `${viewLabel(s)}, terrain view`);
    topo.b.setAttribute('aria-label', `Topo ${s.topoYear}, historic topo`);
    water.chip.textContent = 'Water';
    topo.chip.textContent = `Topo ${s.topoYear}`;
    for (const [k, t] of [['water', water], ['topo', topo]] as const) {
      t.b.setAttribute('aria-pressed', String(s.context[k]));
      t.chip.classList.toggle('on', s.context[k]);
    }
  };
  store.subscribe(render);
  render(store.get());
}
