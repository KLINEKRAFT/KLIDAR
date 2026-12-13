import type maplibregl from 'maplibre-gl';
import type { AppState, Store } from '../state/store';
import { requestProfile, type ProfileResult } from '../scan/client';
import { MAX_PROFILE_M, readProfile } from '../scan/profile';
import { distanceM } from '../field/geo';
import { el, tapTarget } from '../ui/dom';
import { frame } from '../ui/aug';
import { mountSheet } from '../ui/sheet';
import { sectionSvg } from '../ui/candidateSheet';
import { showToast } from '../ui/toast';
import { whenStyleReady } from '../map/ready';

type LngLat = [number, number];
const SRC = 'profile-line';
const ACCENT = '#D9E8FF';
const M_PER_DEG = 111320;

const ERRORS: Record<string, string> = {
  'no-tiles': 'No 1 m lidar covers this line.',
  // The lookup reports a request that never completed as 'offline', whether the phone or the service is at fault.
  offline: 'Elevation service not responding, so this line cannot be read.',
  unavailable: 'Elevation service not responding, so this line cannot be read.',
  cancelled: 'Stopped. Draw the line again.',
};

/** Hold a line to MAX_PROFILE_M by pulling its end back towards the start. */
export function clampLine(a: LngLat, b: LngLat): [LngLat, LngLat] {
  const len = distanceM({ lng: a[0], lat: a[1] }, { lng: b[0], lat: b[1] });
  if (len <= MAX_PROFILE_M) return [a, b];
  const t = MAX_PROFILE_M / len;
  return [a, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]];
}

/** An east-west line through a point, three times the feature's width and at least 60 m. */
export function lineAround(lat: number, lng: number, diameterM: number): [LngLat, LngLat] {
  const half = Math.min(MAX_PROFILE_M, Math.max(60, 3 * diameterM)) / 2;
  const dLng = half / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));
  return [[lng - dLng, lat], [lng + dLng, lat]];
}

function features(s: AppState): GeoJSON.FeatureCollection {
  const p = s.profile;
  const out: GeoJSON.Feature[] = [];
  if (p?.a && p.b) out.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [p.a, p.b] } });
  for (const [k, pt] of [['A', p?.a], ['B', p?.b]] as const) if (pt) out.push({ type: 'Feature', properties: { end: k }, geometry: { type: 'Point', coordinates: pt } });
  return { type: 'FeatureCollection', features: out };
}

/**
 * The elevation profile tool: tap two points on the map and see the ground between
 * them from 1 m lidar, with a plain reading of its shape. Nothing is saved or sent
 * beyond the lidar tiles the line needs.
 */
export function mountProfileTool(
  drawRoot: HTMLElement,
  sheetRoot: HTMLElement,
  map: maplibregl.Map,
  store: Store<AppState>,
  request: (a: LngLat, b: LngLat) => Promise<ProfileResult> = requestProfile,
): void {
  const host = el('div');
  drawRoot.append(host);
  let panel: { node: HTMLElement; update: (s: AppState) => void } | null = null;
  let lastData = '';

  let lastProfile: AppState['profile'] | undefined;
  const draw = (s: AppState) => {
    if (s.profile === lastProfile) return;
    lastProfile = s.profile;
    const data = features(s);
    const key = JSON.stringify(data);
    if (key === lastData) return;
    lastData = key;
    whenStyleReady(map, () => {
      const src = map.getSource(SRC) as maplibregl.GeoJSONSource | undefined;
      if (src) { src.setData(data); return; }
      map.addSource(SRC, { type: 'geojson', data });
      map.addLayer({ id: 'profile-line', type: 'line', source: SRC, filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': ACCENT, 'line-width': 2 } });
      map.addLayer({ id: 'profile-ends', type: 'circle', source: SRC, filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#0B0F14', 'circle-stroke-color': ACCENT, 'circle-stroke-width': 1.5 } });
    });
  };

  const build = () => {
    const step = el('p', { className: 'hint' });
    const cancel = tapTarget(el('button', { className: 'outline cap', text: 'Cancel' }));
    cancel.addEventListener('click', () => store.set({ profile: null }));
    const node = frame(el('div', { className: 'panel draw-panel', attrs: { role: 'dialog', 'aria-label': 'Profile' } },
      el('div', { className: 'acct-row hunt-head' }, el('span', { className: 'cap', text: 'Profile' }), cancel),
      step,
      el('p', { className: 'mono hint', text: `Up to ${MAX_PROFILE_M} m. Read from 1 m lidar.` })));
    return { node, update: (s: AppState) => { step.textContent = s.profile?.a ? 'Tap the end of the line.' : 'Tap the start of the line.'; } };
  };

  map.on('click', (e: maplibregl.MapMouseEvent) => {
    const p = store.get().profile;
    if (!p || p.b) return;
    const pt: LngLat = [e.lngLat.lng, e.lngLat.lat];
    if (!p.a) { store.set({ profile: { a: pt, b: null } }); return; }
    const [a, b] = clampLine(p.a, pt);
    if (b !== pt) showToast(`Lines are held to ${MAX_PROFILE_M} m`);
    store.set({ profile: { a, b }, sheet: 'profile' });
  });

  const render = (s: AppState) => {
    // A finished line lives as long as its sheet.
    if (s.profile?.b && s.sheet !== 'profile') { store.set({ profile: null }); return; }
    draw(s);
    const drawing = !!s.profile && !s.profile.b;
    document.body.classList.toggle('profile-drawing', drawing);
    if (!drawing) { if (panel) { host.replaceChildren(); panel = null; } return; }
    if (!panel) { panel = build(); host.replaceChildren(panel.node); }
    panel.update(s);
  };
  store.subscribe(render);
  render(store.get());

  mountSheet(sheetRoot, store, 'profile', (body) => {
    const meta = el('p', { className: 'mono hint' });
    const chart = el('div', { className: 'xsecs' });
    const reading = el('p', { className: 'profile-reading' });
    const redraw = tapTarget(el('button', { className: 'outline cap', text: 'Redraw' }));
    redraw.addEventListener('click', () => store.set({ profile: { a: null, b: null }, sheet: 'none' }));
    const close = tapTarget(el('button', { className: 'outline cap', text: 'Close' }));
    close.addEventListener('click', () => store.set({ sheet: 'none' }));
    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Profile' }), el('span', { className: 'cap', text: '1 m lidar' })),
      meta, chart, reading,
      el('p', { className: 'hint', text: 'A reading of the ground shape only: a possibility to look at, not a confirmed site. Look from the desk; do not go to the spot or dig.' }),
      el('div', { className: 'hunt-acts' }, redraw, close),
    );
    let key = '';
    let seq = 0;
    let slow = 0;
    const read = (a: LngLat, b: LngLat, len: number) => {
      const mine = ++seq;
      const wait = el('p', { className: 'hint', text: 'Reading 1 m lidar…' });
      chart.replaceChildren(wait);
      reading.textContent = '';
      clearTimeout(slow);
      slow = window.setTimeout(() => { if (mine === seq) wait.textContent = 'Still reading. The elevation service is slow to answer.'; }, 8000);
      void request(a, b).then((r) => {
        if (mine !== seq) return;
        clearTimeout(slow);
        if ('error' in r) {
          const retry = tapTarget(el('button', { className: 'outline cap status-retry', text: 'Retry' }));
          retry.addEventListener('click', () => read(a, b, len));
          chart.replaceChildren(el('p', { className: 'hint', attrs: { role: 'status' }, text: ERRORS[r.error] ?? 'Could not read lidar for this line.' }), ...(r.error === 'no-tiles' ? [] : [retry]));
          return;
        }
        const rd = readProfile(r.data);
        const zs = r.data.z;
        meta.textContent = `${len} m line · A to B · ${(Math.max(...zs) - Math.min(...zs)).toFixed(1)} m relief`;
        chart.replaceChildren(sectionSvg(r.data, 'Profile', false));
        reading.textContent = rd.text;
      });
    };
    return (s) => {
      const p = s.profile;
      if (!p?.a || !p.b) return;
      const k = `${p.a}|${p.b}`;
      if (k === key) return;
      key = k;
      const len = Math.round(distanceM({ lng: p.a[0], lat: p.a[1] }, { lng: p.b[0], lat: p.b[1] }));
      meta.textContent = `${len} m line · A to B`;
      read(p.a, p.b, len);
    };
  });
}
