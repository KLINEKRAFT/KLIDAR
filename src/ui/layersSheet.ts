import type { AppState, ReliefScale, Store, TerrainView } from '../state/store';
import { el } from './dom';
import { mountSheet, segment } from './sheet';

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compassPoint = (deg: number) => POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

function slider(label: string, min: number, max: number, onInput: (v: number) => void) {
  const input = el('input', { attrs: { type: 'range', min: String(min), max: String(max), step: '1', 'aria-label': label } });
  input.addEventListener('input', () => onInput(Math.round(Number(input.value))));
  const readout = el('span', { className: 'mono readout' });
  const node = el('div', { className: 'row-ctl' }, el('div', { className: 'row-head' }, el('span', { className: 'cap', text: label }), readout), input);
  return { node, input, readout };
}

const COMPUTE_TEXT: Record<string, string> = {
  loading: 'Computing from 1 m lidar…',
  ready: 'Computed view on',
  'no-tiles': 'No 1 m lidar here',
  offline: 'Offline: cannot read lidar',
};

export function mountLayersSheet(root: HTMLElement, store: Store<AppState>): void {
  mountSheet(root, store, 'layers', body => {
    const view = segment<TerrainView>(
      [
        { label: 'Hillshade', value: 'hillshade' },
        { label: 'Relief', value: 'relief' },
        { label: 'Slope', value: 'slope' },
        { label: 'Sky view', value: 'sky' },
      ],
      v => store.set({ view: v }),
    );
    const scale = segment<ReliefScale>(
      [{ label: '5 m', value: 5 }, { label: '15 m', value: 15 }, { label: '36 m', value: 36 }],
      v => store.set({ reliefScale: v }),
    );
    const sun = slider('Sun angle', 0, 359, v => store.set({ sunAzimuth: v }));
    const ve = slider('Height exaggeration', 1, 8, v => store.set({ exaggeration: v }));
    const fnd = segment<'show' | 'hide'>([{ label: 'Show', value: 'show' }, { label: 'Hide', value: 'hide' }], v => store.set({ showFinds: v === 'show' }));
    const pub = segment<'show' | 'hide'>([{ label: 'Show', value: 'show' }, { label: 'Hide', value: 'hide' }], v => store.set({ showPublic: v === 'show' }));
    const known = segment<'show' | 'hide'>([{ label: 'Show', value: 'show' }, { label: 'Hide', value: 'hide' }], v => store.set({ showKnown: v === 'show' }));
    const status = el('p', { className: 'mono hint compute-status' });
    const ctx = (name: string, src: string) =>
      el('div', { className: 'ctx-row' }, el('div', {}, el('div', { text: name }), el('div', { className: 'mono hint', text: src })), el('span', { className: 'cap', text: 'Coming soon' }));

    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Layers' }), el('span', { className: 'cap', text: '3DEP · best available' })),
      el('div', { className: 'cap sec', text: 'Terrain view' }), view.node,
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Scale' }), scale.node),
      el('p', { className: 'hint', text: 'Relief, sky view and a custom sun or exaggeration are computed on the phone from 1 m lidar for the centre 2 km of the map.' }),
      status,
      sun.node, ve.node,
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Known sites' }), known.node),
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Public sites' }), pub.node),
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Saved finds' }), fnd.node),
      el('div', { className: 'cap sec', text: 'Context' }),
      ctx('Water', 'USGS NHD'), ctx('Historic topo', 'USGS topoView'), ctx('Aerial photos', 'USDA NAIP'), ctx('Soils', 'USDA SSURGO'),
    );

    return s => {
      view.set(s.view);
      status.textContent = COMPUTE_TEXT[s.computeStatus] ?? (s.computeStatus === 'idle' ? '' : 'Could not compute this view here');
      known.set(s.showKnown ? 'show' : 'hide');
      pub.set(s.showPublic ? 'show' : 'hide');
      fnd.set(s.showFinds ? 'show' : 'hide');
      scale.set(s.reliefScale);
      sun.input.value = String(s.sunAzimuth);
      sun.readout.textContent = `${s.sunAzimuth}° ${compassPoint(s.sunAzimuth)}`;
      ve.input.value = String(s.exaggeration);
      ve.readout.textContent = `${s.exaggeration}×`;
    };
  });
}
