import type { AppState, ContextLayer, ReliefScale, Store, TerrainView, TerritoryState, WellsState } from '../state/store';
import { CONTEXT_SOURCES, NAIP_PICKS, TOPO_YEARS } from '../map/contextLayers';
import { setAerialOpacity } from '../map/aerialOpacity';
import { el, tapTarget } from './dom';
import { mountSheet, segment } from './sheet';
import { DETAIL_RADII } from '../scan/detailArea';
import { ownCloudRow } from './ownCloudRow';

const radiusLabel = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);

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
  unavailable: 'The lidar service is having trouble. Try again later.',
};

const WELLS_TEXT: Record<WellsState['status'], (n: number) => string> = {
  idle: () => '',
  zoom: () => 'Zoom in closer to show wells',
  outside: () => 'Well records cover Oklahoma only',
  loading: () => 'Looking up wells...',
  ready: (n) => (n ? `${n.toLocaleString('en-US')} in view` : 'None recorded in view'),
};

const TERRITORY_TEXT: Partial<Record<TerritoryState['status'], string>> = {
  loading: 'Looking up…',
  'no-key': 'Needs a Native Land API key on the server',
  unavailable: 'Native Land is not answering',
  offline: 'Offline',
};

export function mountLayersSheet(root: HTMLElement, store: Store<AppState>): void {
  mountSheet(root, store, 'layers', body => {
    // Two rows of three so the labels fit a phone; only one view is pressed across both.
    const view = segment<TerrainView>(
      [
        { label: 'Hillshade', value: 'hillshade' },
        { label: 'Relief', value: 'relief' },
        { label: 'Slope', value: 'slope' },
      ],
      v => store.set({ view: v }),
    );
    const view2 = segment<TerrainView>(
      [
        { label: 'Sky view', value: 'sky' },
        { label: 'Openness', value: 'open' },
        { label: 'Contours', value: 'contours' },
      ],
      v => store.set({ view: v }),
    );
    view.node.classList.add('view-seg');
    view2.node.classList.add('view-seg');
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
    const ctx = (k: ContextLayer, name: string) => {
      const src = el('div', { className: 'mono hint' });
      const seg = segment<'show' | 'hide'>([{ label: 'Show', value: 'show' }, { label: 'Hide', value: 'hide' }], v => {
        const s = store.get();
        store.set({ context: { ...s.context, [k]: v === 'show' } });
      });
      const node = el('div', { className: 'ctx-row' }, el('div', {}, el('div', { text: name }), src), seg.node);
      return { node, src, seg };
    };
    const rows = { water: ctx('water', 'Water'), topo: ctx('topo', 'Historic topo'), aerial: ctx('aerial', 'Aerial photos'), soils: ctx('soils', 'Soils') };
    // Aerial year: the newest photos, or a picked NAIP year. Picking one switches the layer on.
    const yearHint = el('div', { className: 'mono hint' });
    const yearSeg = segment<string>(
      [{ label: 'Newest', value: 'newest' }, ...NAIP_PICKS.map((p) => ({ label: String(p.year), value: String(p.year) }))],
      v => {
        const s = store.get();
        store.set({ aerialPick: v === 'newest' ? null : Number(v), aerialPickStatus: 'ok', context: { ...s.context, aerial: true } });
      },
    );
    const aerialYearRow = el('div', { className: 'ctx-row aerial-year' }, el('div', {}, el('div', { text: 'Aerial year' }), yearHint), yearSeg.node);
    const terrSrc = el('div', { className: 'mono hint territory-names' });
    const terrSeg = segment<'show' | 'hide'>([{ label: 'Show', value: 'show' }, { label: 'Hide', value: 'hide' }], v => {
      store.set({ territories: { ...store.get().territories, on: v === 'show' } });
    });
    const terr = el('div', { className: 'ctx-row' }, el('div', {}, el('div', { text: 'Territories' }), el('div', { className: 'mono hint', text: 'Native Land Digital · map centre' }), terrSrc), terrSeg.node);
    const wellsSrc = el('div', { className: 'mono hint wells-status' });
    const wellsSeg = segment<'show' | 'hide'>([{ label: 'Show', value: 'show' }, { label: 'Hide', value: 'hide' }], v => {
      store.set({ wells: { ...store.get().wells, on: v === 'show' } });
    });
    const wellsRow = el('div', { className: 'ctx-row' }, el('div', {}, el('div', { text: 'Oil and gas wells' }), el('div', { className: 'mono hint', text: 'Oklahoma Corporation Commission · view' }), wellsSrc), wellsSeg.node);
    // Detail area: read once around the map centre and kept while the map moves.
    const radius = segment<number>(DETAIL_RADII.map((m) => ({ label: radiusLabel(m), value: m })), (m) => {
      const d = store.get().detailArea;
      store.set({ detailRadius: m, ...(d ? { detailArea: { ...d, radiusM: m } } : {}) });
    });
    const pinBtn = tapTarget(el('button', { className: 'outline cap detail-btn', text: 'Pin at map centre' }));
    pinBtn.addEventListener('click', () => { const s = store.get(); store.set({ detailArea: { lng: s.center.lng, lat: s.center.lat, radiusM: s.detailRadius } }); });
    const clearBtn = tapTarget(el('button', { className: 'outline cap detail-btn', text: 'Clear pin' }));
    clearBtn.addEventListener('click', () => store.set({ detailArea: null }));
    const detailState = el('p', { className: 'mono hint detail-state' });
    const detail = el('div', { className: 'detail-area' },
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Radius' }), radius.node),
      el('div', { className: 'detail-actions' }, pinBtn, clearBtn), detailState,
      el('p', { className: 'hint', text: 'Quicker: long-press anywhere on the map to pin there. Reads the lidar around the map centre once and draws it at half-metre pixels, so it stays sharp when you zoom in close. It stays put while you pan, and every view but slope is drawn from it. The lidar itself is 1 m, so the finer pixels smooth it and add no new detail.' }));
    const aerialOpacity = slider('Aerial opacity', 0, 100, v => setAerialOpacity(store, v));
    const own = ownCloudRow(store);
    const topoYear = slider('Topo year', TOPO_YEARS[0], TOPO_YEARS[1], v => store.set({ topoYear: v }));

    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Layers' }), el('span', { className: 'cap', text: '3DEP · best available' })),
      el('div', { className: 'cap sec', text: 'Terrain view' }), view.node, view2.node,
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Scale' }), scale.node),
      el('p', { className: 'hint', text: 'Relief, sky view, openness, contours and a custom sun or exaggeration are computed on the phone from 1 m lidar for the centre 2 km of the map, or for a pinned detail area.' }),
      el('p', { className: 'hint', text: 'Openness lights rounded rises and darkens ditches whatever the sun direction. Contours draws a line every 0.25 m, brighter on whole metres: a low mound shows as a small closed ring. Either can also be a natural knoll, spoil or a modern pad, so treat every ring as a possibility only.' }),
      status,
      sun.node, ve.node,
      el('div', { className: 'cap sec', text: 'Detail area' }), detail,
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Known sites' }), known.node),
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Public sites' }), pub.node),
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Saved finds' }), fnd.node),
      el('div', { className: 'cap sec', text: 'Context' }),
      rows.water.node, rows.topo.node, topoYear.node, rows.aerial.node, aerialYearRow, aerialOpacity.node, rows.soils.node, wellsRow,
      el('p', { className: 'hint', text: 'Context layers come straight from public map services; they see the area on screen, as the terrain tiles do.' }),
      terr,
      el('p', { className: 'hint', text: 'Territories from Native Land Digital (native-land.ca). Approximate, not official or legal boundaries; check with the nations themselves. Looked up for the map centre only while shown, and never saved.' }),
      el('div', { className: 'cap sec', text: 'My point cloud' }), own.node,
      el('p', { className: 'hint', text: 'A COPC file (.copc.laz), for example from a drone. It is read in place on this device and never uploaded. The pick is forgotten when the app closes. Open the 3D view to look at it.' }),
    );

    return s => {
      own.update(s);
      view.set(s.view);
      view2.set(s.view);
      for (const k of Object.keys(rows) as ContextLayer[]) rows[k].seg.set(s.context[k] ? 'show' : 'hide');
      rows.water.src.textContent = `${CONTEXT_SOURCES.water} · current`;
      rows.topo.src.textContent = `${CONTEXT_SOURCES.topo} · newest on or before ${s.topoYear}`;
      const pick = NAIP_PICKS.find((p) => p.year === s.aerialPick);
      const picked = pick && s.aerialPickStatus === 'ok';
      rows.aerial.src.textContent = picked
        ? `${CONTEXT_SOURCES.aerial} · ${pick.year} · ${pick.gsd} m · Planetary Computer`
        : s.context.aerial && s.aerialYear && !pick ? `${CONTEXT_SOURCES.aerial} · ${s.aerialYear}` : `${CONTEXT_SOURCES.aerial} · newest year`;
      yearSeg.set(pick ? String(pick.year) : 'newest');
      yearHint.textContent = pick && s.aerialPickStatus === 'unavailable'
        ? 'Could not reach Planetary Computer. Showing the newest year.'
        : pick ? `Photos taken in ${pick.year}, ${pick.gsd} m pixels` : 'Newest photos available';
      rows.soils.src.textContent = `${CONTEXT_SOURCES.soils} · current`;
      const shownOpacity = s.context.aerial ? s.aerialOpacity : 0;
      if (Number(aerialOpacity.input.value) !== shownOpacity) aerialOpacity.input.value = String(shownOpacity);
      aerialOpacity.readout.textContent = `${shownOpacity}%`;
      wellsSeg.set(s.wells.on ? 'show' : 'hide');
      wellsSrc.textContent = s.wells.on ? WELLS_TEXT[s.wells.status](s.wells.count) : '';
      terrSeg.set(s.territories.on ? 'show' : 'hide');
      terrSrc.textContent = s.territories.on ? (TERRITORY_TEXT[s.territories.status] ?? (s.territories.names.join(' · ') || 'None listed at the map centre')) : '';
      topoYear.input.value = String(s.topoYear);
      topoYear.readout.textContent = String(s.topoYear);
      status.textContent = COMPUTE_TEXT[s.computeStatus] ?? (s.computeStatus === 'idle' ? '' : 'Could not compute this view here');
      const d = s.detailArea;
      radius.set(d ? d.radiusM : s.detailRadius);
      pinBtn.textContent = d ? 'Move pin here' : 'Pin at map centre';
      clearBtn.toggleAttribute('hidden', !d);
      detailState.textContent = d ? `Pinned · ${radiusLabel(d.radiusM)} each way · ${d.radiusM * 2 <= 1100 ? '0.5 m pixels' : '1 m pixels'}` : '';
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
