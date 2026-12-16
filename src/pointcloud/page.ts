// Screen 7: the 3D point-cloud view around a candidate or the map centre.
import type { AppState, Store } from '../state/store';
import { el, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';
import { frame } from '../ui/aug';
import { segment } from '../ui/sheet';
import { colorize, DEFAULT_PALETTE, GROUP_LABEL, LAYER_ORDER, RELIEF_FULL_M, classGroup, type ColorMode, type Palette } from './colors';
import { RELIEF_RADIUS_M } from './terrain';
import { loadD25Points, loadOwnPoints, loadPoints } from './client';
import { d25TilesFor } from './d25';
import type { D25Tile } from './d25Index';
import { adoptOwnFile, getOwnFile, OWN_ERROR_TEXT } from './ownFile';
import { BOX_M } from './read';
import type { PointResult, PointSet } from './types';

export interface Slice { on: boolean; at: number; width: number }
/** Points that are not ground (trees, brush, buildings): drawn as they are, as a faint ghost, or not at all. */
export type TreesMode = 'show' | 'ghost' | 'off';
export interface SceneApi {
  setPoints(p: PointSet): void;
  setColors(c: Float32Array): void;
  setExaggeration(v: number): void;
  setSlice(s: Slice): void;
  setExploded(on: boolean): void;
  setTrees(mode: TreesMode): void;
  /** Edge lighting: darken where depth steps, so the shape of the ground reads. */
  setEdges(on: boolean): void;
  /** Pixels at the bottom of the canvas covered by the controls. */
  setInset(px: number): void;
  dispose(): void;
}
export interface PointsDeps {
  load: (lat: number, lng: number, onProgress: (done: number, total: number) => void, sizeM?: number, signal?: AbortSignal) => Promise<PointResult>;
  createScene: (host: HTMLElement) => Promise<SceneApi>;
  /** Points from the user's own file; the default reads the file picked in Layers or on this page. */
  loadOwn?: (lat: number, lng: number, onProgress: (done: number, total: number) => void, signal?: AbortSignal) => Promise<PointResult>;
  /** Points from the USGS 2025 lidar tiles around the spot. */
  loadD25?: (lat: number, lng: number, onProgress: (done: number, total: number) => void, sizeM?: number, signal?: AbortSignal) => Promise<PointResult>;
  /** The 2025 lidar tiles a box needs; none means D25 does not reach this spot. */
  d25Tiles?: (lat: number, lng: number, sizeM?: number) => D25Tile[];
}
type Source = '3dep' | 'd25' | 'file';

const PALETTE_KEY = 'klidar.pointPalette';
const TREES_KEY = 'klidar.pointTrees';
const EDGES_KEY = 'klidar.pointEdges';
const RELIEF_NOTE = `Orange stands above the ground within ${RELIEF_RADIUS_M} m, blue below; full colour at ${RELIEF_FULL_M} m.`;
const ABOVE_NOTE = 'Green by height above the ground: trees, brush and buildings alike.';
const DEFAULT_EXAG = 2;
const ERRORS: Record<string, string> = {
  'no-data': 'No 3DEP point cloud covers this spot yet.',
  offline: 'Offline. The point cloud needs a connection.',
  unavailable: 'Could not read the point cloud here. Try again later.',
};
const D25_ERRORS: Record<string, string> = {
  'no-data': 'No 2025 lidar points at this spot.',
  offline: 'Offline. The 2025 lidar needs a connection.',
  unavailable: 'Could not read the 2025 lidar here. Sign in and try again.',
};
const NOT_COVERED = 'This file does not cover this spot.';
const FILE_UNREADABLE = 'Could not read this file.';
const NOTE: Record<Source, string> = { '3dep': 'Public 3DEP lidar points.', d25: 'Public USGS 2025 lidar points.', file: 'Your own file. It stays on this device.' };
const KICKER: Record<Source, string> = { '3dep': '3D · USGS 3DEP', d25: '3D · USGS 2025 lidar', file: '3D · My file' };
const SOURCE_LABEL: Record<Source, string> = { '3dep': '3DEP', d25: '2025 lidar', file: 'My file' };
const LOADING: Record<Source, string> = { '3dep': 'Finding the point cloud…', d25: 'Finding the 2025 lidar…', file: 'Reading your file…' };
const density = (d: number) => (d >= 10 ? Math.round(d).toLocaleString('en-US') : d.toFixed(1));

function saved(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function keep(key: string, v: string): void {
  // Storage can be full or blocked; the choice still applies for this visit.
  try { localStorage.setItem(key, v); } catch { /* not kept */ }
}

function savedPalette(): Palette {
  try { return { ...DEFAULT_PALETTE, ...JSON.parse(localStorage.getItem(PALETTE_KEY) ?? '{}') }; } catch { return { ...DEFAULT_PALETTE }; }
}

function slider(label: string, min: number, max: number, value: number, onInput: (v: number) => void, fmt: (v: number) => string) {
  const input = el('input', { attrs: { type: 'range', min: String(min), max: String(max), step: '1', value: String(value), 'aria-label': label } });
  const readout = el('span', { className: 'mono readout', text: fmt(value) });
  input.addEventListener('input', () => { const v = Math.round(Number(input.value)); readout.textContent = fmt(v); onInput(v); });
  return el('div', { className: 'row-ctl' }, el('div', { className: 'row-head' }, el('span', { className: 'cap', text: label }), readout), input);
}

const defaultDeps: PointsDeps = {
  load: (lat, lng, onProgress, sizeM, signal) => loadPoints(lat, lng, onProgress, { sizeM, signal }),
  createScene: async (host) => (await import('./scene')).createScene(host),
};

/** The 3D page, shown while `page.name` is 'points'. */
export function mountPointsPage(root: HTMLElement, store: Store<AppState>, deps: PointsDeps = defaultDeps): void {
  const loadOwn: NonNullable<PointsDeps['loadOwn']> = deps.loadOwn ?? (async (lat, lng, onProgress, signal) => {
    const file = getOwnFile(), own = store.get().ownCloud;
    return file && own ? loadOwnPoints(file, own, lat, lng, onProgress, { signal }) : { error: 'no-data' };
  });
  const loadD25: NonNullable<PointsDeps['loadD25']> = deps.loadD25 ?? ((lat, lng, onProgress, sizeM, signal) => loadD25Points(lat, lng, onProgress, { sizeM, signal }));
  const d25Tiles = deps.d25Tiles ?? d25TilesFor;
  let openKey = '';
  let teardown: () => void = () => {};
  let setBack: (fromSite?: string) => void = () => {};

  // fromSite is not part of the key: it changes where back goes, not which points are shown.
  const render = (s: AppState) => {
    const key = s.page.name === 'points' ? `${s.page.lat},${s.page.lng},${s.page.sizeM ?? ''}` : '';
    if (s.page.name === 'points') setBack(s.page.fromSite);
    if (key === openKey) return;
    openKey = key;
    teardown();
    teardown = () => {};
    setBack = () => {};
    root.replaceChildren();
    if (s.page.name === 'points') { teardown = open(s.page.lat, s.page.lng, s.page.label, s.page.sizeM); setBack(s.page.fromSite); }
  };

  const open = (lat: number, lng: number, label: string, sizeM?: number): (() => void) => {
    let closed = false;
    let scene: SceneApi | null = null;
    let points: PointSet | null = null;
    let mode: ColorMode = 'height';
    let palette = savedPalette();
    let exag = DEFAULT_EXAG;
    const slice: Slice = { on: false, at: 0, width: 6 };
    let exploded = false;
    const t0 = saved(TREES_KEY);
    let trees: TreesMode = t0 === 'ghost' || t0 === 'off' ? t0 : 'show';
    let edges = saved(EDGES_KEY) !== 'off';
    const inside = (c: NonNullable<AppState['ownCloud']>) => lng >= c.bounds[0] && lng <= c.bounds[2] && lat >= c.bounds[1] && lat <= c.bounds[3];
    const own0 = store.get().ownCloud;
    let source: Source = own0 && inside(own0) ? 'file' : '3dep';
    let loadSeq = 0;
    let reading: AbortController | null = null;

    const back = tapTarget(frame(el('button', { className: 'panel btn', attrs: { 'aria-label': 'Back to map' } }, icon('chevronLeft'))));
    let backTo: string | undefined;
    setBack = (fromSite) => { backTo = fromSite; back.setAttribute('aria-label', fromSite ? 'Back to site' : 'Back to map'); };
    back.addEventListener('click', () => store.set({ page: backTo ? { name: 'site', slug: backTo } : { name: 'map' } }));
    const canvasHost = el('div', { className: 'pc-canvas' });
    const status = el('div', { className: 'pc-status mono', text: 'Finding the point cloud…' });
    const info = el('p', { className: 'mono hint pc-info' });
    const note = el('p', { className: 'hint', text: NOTE[source] });
    const kicker = el('span', { className: 'cap page-kicker', text: KICKER[source] });
    const flyBtn = tapTarget(el('button', { className: 'outline cap pc-fly', text: 'Fly to file' }));
    flyBtn.addEventListener('click', () => {
      const c = store.get().ownCloud;
      if (!c) return;
      const [w, s, e, n] = c.bounds;
      window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { lng: (w + e) / 2, lat: (s + n) / 2, zoom: 15 } }));
      store.set({ page: { name: 'map' } });
    });

    const recolor = () => { if (scene && points) scene.setColors(colorize(points, mode, palette)); };
    const pickers = el('div', { className: 'pc-pickers' });
    const picker = (k: keyof Palette, text: string) => {
      const input = el('input', { attrs: { type: 'color', value: palette[k], 'aria-label': `${text} colour` } });
      input.addEventListener('input', () => {
        palette = { ...palette, [k]: input.value };
        // Storage can be full or blocked; the colour still applies for this visit.
        try { localStorage.setItem(PALETTE_KEY, JSON.stringify(palette)); } catch { /* not kept */ }
        recolor();
      });
      return el('label', { className: 'pc-pick' }, input, el('span', { className: 'cap', text }));
    };
    const modeNote = el('p', { className: 'hint pc-mode-note' });
    const paintPickers = () => {
      modeNote.textContent = mode === 'relief' ? RELIEF_NOTE : mode === 'above' ? ABOVE_NOTE : '';
      modeNote.toggleAttribute('hidden', !modeNote.textContent);
      if (mode === 'relief') {
        pickers.replaceChildren();
      } else if (mode === 'above') {
        pickers.replaceChildren(picker('ground', 'Ground'), picker('vegetation', 'Above ground'));
      } else if (mode === 'class') {
        const present = new Set(points ? Array.from(points.cls, classGroup) : LAYER_ORDER);
        pickers.replaceChildren(...LAYER_ORDER.filter(g => present.has(g)).map(g => picker(g, GROUP_LABEL[g])));
      } else {
        pickers.replaceChildren(picker('low', 'Low'), picker('high', 'High'));
      }
    };

    const modeSeg = segment<ColorMode>([
      { label: 'Height', value: 'height' }, { label: 'Relief', value: 'relief' }, { label: 'Above', value: 'above' },
      { label: 'Class', value: 'class' }, { label: 'Bright', value: 'intensity' },
    ], (v) => {
      mode = v; modeSeg.set(v); paintPickers(); recolor();
    });
    modeSeg.set(mode);
    paintPickers();

    const toggle = (text: string, onTap: (on: boolean) => void) => {
      const b = tapTarget(el('button', { className: 'outline cap pc-toggle', text, attrs: { 'aria-pressed': 'false' } }));
      b.addEventListener('click', () => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); onTap(on); });
      return b;
    };
    const sliceCtl = el('div', { className: 'pc-slice', attrs: { hidden: '' } },
      slider('Slice position', -BOX_M / 2, BOX_M / 2, 0, (v) => { slice.at = v; scene?.setSlice(slice); }, (v) => `${v > 0 ? `${v} m N` : v < 0 ? `${-v} m S` : 'centre'}`),
      slider('Slice width', 2, 30, slice.width, (v) => { slice.width = v; scene?.setSlice(slice); }, (v) => `${v} m`));
    const sliceBtn = toggle('Slice', (on) => { slice.on = on; sliceCtl.toggleAttribute('hidden', !on); scene?.setSlice({ ...slice }); });
    const explodeBtn = toggle('Exploded', (on) => { exploded = on; scene?.setExploded(on); legend.toggleAttribute('hidden', !on); });
    const legend = el('p', { className: 'mono hint pc-legend', attrs: { hidden: '' } });
    const edgesBtn = toggle('Edges', (on) => { edges = on; keep(EDGES_KEY, on ? 'on' : 'off'); scene?.setEdges(on); });
    edgesBtn.setAttribute('aria-pressed', String(edges));

    // Trees: everything that is not ground, worked out from height above the ground, since most public lidar
    // leaves trees unclassified.
    const treesSeg = segment<TreesMode>([{ label: 'Show', value: 'show' }, { label: 'Ghost', value: 'ghost' }, { label: 'Off', value: 'off' }], (v) => {
      trees = v; treesSeg.set(v); keep(TREES_KEY, v); scene?.setTrees(v);
    });
    treesSeg.set(trees);
    const treesRow = el('div', { className: 'scale-row pc-trees' }, el('span', { className: 'cap', text: 'Trees' }), treesSeg.node);

    // Source: public 3DEP lidar, or the user's own file once one is chosen.
    // Public 3DEP always; 2025 lidar where USGS flew it; My file once a file is chosen. Rebuilt when that changes.
    const hasD25 = d25Tiles(lat, lng, sizeM).length > 0;
    const sourceRow = el('div', { className: 'scale-row pc-source' });
    let sourceSeg: ReturnType<typeof segment<Source>> | null = null;
    const syncOwnUi = () => {
      const options: Source[] = ['3dep', ...(hasD25 ? ['d25' as const] : []), ...(store.get().ownCloud ? ['file' as const] : [])];
      sourceSeg = segment<Source>(options.map((v) => ({ label: SOURCE_LABEL[v], value: v })), (v) => {
        if (v === source) return;
        source = v;
        run();
      });
      sourceSeg.set(source);
      sourceRow.replaceChildren(el('span', { className: 'cap', text: 'Source' }), sourceSeg.node);
      sourceRow.toggleAttribute('hidden', options.length < 2);
    };
    syncOwnUi();
    const fileInput = el('input', { attrs: { type: 'file', accept: '.laz', hidden: '', 'aria-label': 'Choose a point cloud file' } });
    const chooseBtn = tapTarget(el('button', { className: 'outline cap pc-choose', text: 'Choose a file' }));
    const pickMsg = el('p', { className: 'hint own-msg', attrs: { role: 'status' } });
    chooseBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0] ?? null;
      if (!file) return;
      pickMsg.textContent = '';
      const err = await adoptOwnFile(store, file);
      try { fileInput.value = ''; } catch { /* not resettable */ }
      if (closed) return;
      pickMsg.textContent = err ? OWN_ERROR_TEXT[err] : '';
      if (err) return;
      syncOwnUi();
      source = 'file';
      run();
    });

    const controls = el('div', { className: 'pc-controls' },
      el('div', { className: 'cap sec', text: 'Colour by' }), modeSeg.node, pickers, modeNote, treesRow,
      slider('Height exaggeration', 1, 8, exag, (v) => { exag = v; scene?.setExaggeration(v); }, (v) => `${v}×`),
      el('div', { className: 'pc-toggles' }, sliceBtn, explodeBtn, edgesBtn), sliceCtl, legend,
      sourceRow, chooseBtn, fileInput, pickMsg, info, note);
    const panel = frame(el('div', { className: 'panel pc-panel' }, controls));
    const hide = tapTarget(el('button', { className: 'outline cap pc-hide', text: 'Hide controls' }));
    const bottom = el('div', { className: 'pc-bottom' }, hide, panel);
    // Keep the opened spot in the middle of the part of the screen the controls leave clear.
    const coveredPx = () => {
      const host = canvasHost.getBoundingClientRect(), b = bottom.getBoundingClientRect();
      return host.height && b.height ? Math.max(0, host.bottom - b.top) : 0;
    };
    const syncInset = () => scene?.setInset(coveredPx());
    const insetObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(syncInset) : null;
    insetObserver?.observe(bottom);
    hide.addEventListener('click', () => {
      const on = panel.toggleAttribute('hidden');
      hide.textContent = on ? 'Show controls' : 'Hide controls';
      syncInset();
    });

    root.append(el('div', { className: 'page pc-page', attrs: { role: 'main', 'aria-label': '3D view' } },
      canvasHost,
      el('div', { className: 'page-head pc-head' }, back, el('div', { className: 'pc-title' }, kicker, el('span', { className: 'pc-label', text: label }))),
      status,
      bottom));

    // Load the chosen source into a fresh scene. A switch while a read is running makes that read stale.
    const run = () => {
      const seq = ++loadSeq;
      const src = source;
      reading?.abort();
      const ctl = (reading = new AbortController());
      scene?.dispose();
      scene = null;
      points = null;
      if (!status.isConnected) bottom.before(status);
      status.textContent = LOADING[src];
      kicker.textContent = KICKER[src];
      note.textContent = NOTE[src];
      info.textContent = '';
      sourceSeg?.set(src);
      const unit = src === 'file' ? 'nodes' : 'tiles';
      void (async () => {
        const onProgress = (done: number, total: number) => { if (!closed && seq === loadSeq) status.textContent = `Reading points · ${done} of ${total} ${unit}`; };
        // Your own file is always read at the usual box; only a known site's 3DEP read carries a size.
        const r = await (src === 'file' ? loadOwn(lat, lng, onProgress, ctl.signal) : src === 'd25' ? loadD25(lat, lng, onProgress, sizeM, ctl.signal) : deps.load(lat, lng, onProgress, sizeM, ctl.signal));
        if (closed || seq !== loadSeq) return;
        if ('error' in r) {
          if (src === 'file') status.replaceChildren(r.error === 'no-data' ? NOT_COVERED : FILE_UNREADABLE, ...(r.error === 'no-data' ? [flyBtn] : []));
          else if (src === 'd25') status.textContent = D25_ERRORS[r.error] ?? D25_ERRORS.unavailable;
          else status.textContent = ERRORS[r.error] ?? ERRORS.unavailable;
          return;
        }
        points = r.data;
        const sliceAt = sliceCtl.querySelector<HTMLInputElement>('input');
        if (sliceAt) { sliceAt.min = String(-points.boxM / 2); sliceAt.max = String(points.boxM / 2); }
        const s = await deps.createScene(canvasHost);
        if (closed || seq !== loadSeq) { s.dispose(); return; }
        scene = s;
        status.remove();
        s.setInset(coveredPx());
        s.setPoints(points);
        paintPickers();
        recolor();
        s.setExaggeration(exag);
        s.setSlice({ ...slice });
        s.setExploded(exploded);
        s.setTrees(trees);
        s.setEdges(edges);
        if (src === 'd25') {
          const st = points.stats;
          info.textContent = [`${points.n.toLocaleString('en-US')} points`, `USGS D25 ${points.year}`, ...(st ? [`${density(st.densityPerM2)} points/m2`, `${Math.round(st.groundShare * 100)}% ground`] : []), `${points.boxM} m box`].join(' · ');
        } else if (src === 'file') {
          const st = points.stats;
          info.textContent = [`${points.n.toLocaleString('en-US')} points`, points.dataset, ...(st ? [`${density(st.densityPerM2)} points/m2`, `${Math.round(st.groundShare * 100)}% ground`] : []), `${points.boxM} m box`].join(' · ');
        } else {
          info.textContent = `${points.n.toLocaleString('en-US')} points · USGS 3DEP ${points.year || ''} · ${points.boxM} m box · post marks the ${label === 'Map centre' ? 'map centre' : 'spot'}`.replace('  ', ' ');
        }
        const seen = points.terrain?.groundSeen;
        if (seen !== undefined && points.n) info.textContent += ` · ground seen in ${Math.round(seen * 100)}% of ${points.terrain!.cellM === 1 ? '1 m' : `${Math.round(points.terrain!.cellM * 10) / 10} m`} cells`;
        const present = new Set(Array.from(points.cls, classGroup));
        legend.textContent = `Bottom to top: ${LAYER_ORDER.filter(g => present.has(g)).map(g => GROUP_LABEL[g]).join(' · ')}`;
      })();
    };
    run();

    return () => { closed = true; reading?.abort(); insetObserver?.disconnect(); scene?.dispose(); scene = null; };
  };

  store.subscribe(render);
  render(store.get());
}
