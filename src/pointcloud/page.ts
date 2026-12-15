// Screen 7: the 3D point-cloud view around a candidate or the map centre.
import type { AppState, Store } from '../state/store';
import { el, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';
import { frame } from '../ui/aug';
import { segment } from '../ui/sheet';
import { colorize, DEFAULT_PALETTE, GROUP_LABEL, LAYER_ORDER, classGroup, type ColorMode, type Palette } from './colors';
import { loadPoints } from './client';
import { BOX_M } from './read';
import type { PointResult, PointSet } from './types';

export interface Slice { on: boolean; at: number; width: number }
export interface SceneApi {
  setPoints(p: PointSet): void;
  setColors(c: Float32Array): void;
  setExaggeration(v: number): void;
  setSlice(s: Slice): void;
  setExploded(on: boolean): void;
  /** Pixels at the bottom of the canvas covered by the controls. */
  setInset(px: number): void;
  dispose(): void;
}
export interface PointsDeps {
  load: (lat: number, lng: number, onProgress: (done: number, total: number) => void, sizeM?: number) => Promise<PointResult>;
  createScene: (host: HTMLElement) => Promise<SceneApi>;
}

const PALETTE_KEY = 'klidar.pointPalette';
const DEFAULT_EXAG = 2;
const ERRORS: Record<string, string> = {
  'no-data': 'No 3DEP point cloud covers this spot yet.',
  offline: 'Offline. The point cloud needs a connection.',
  unavailable: 'Could not read the point cloud here. Try again later.',
};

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
  load: (lat, lng, onProgress, sizeM) => loadPoints(lat, lng, onProgress, { sizeM }),
  createScene: async (host) => (await import('./scene')).createScene(host),
};

/** The 3D page, shown while `page.name` is 'points'. */
export function mountPointsPage(root: HTMLElement, store: Store<AppState>, deps: PointsDeps = defaultDeps): void {
  let openKey = '';
  let teardown: () => void = () => {};

  const render = (s: AppState) => {
    const key = s.page.name === 'points' ? `${s.page.lat},${s.page.lng},${s.page.sizeM ?? ''}` : '';
    if (key === openKey) return;
    openKey = key;
    teardown();
    teardown = () => {};
    root.replaceChildren();
    if (s.page.name === 'points') teardown = open(s.page.lat, s.page.lng, s.page.label, s.page.sizeM);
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

    const back = tapTarget(frame(el('button', { className: 'panel btn', attrs: { 'aria-label': 'Back to map' } }, icon('chevronLeft'))));
    back.addEventListener('click', () => store.set({ page: { name: 'map' } }));
    const canvasHost = el('div', { className: 'pc-canvas' });
    const status = el('div', { className: 'pc-status mono', text: 'Finding the point cloud…' });
    const info = el('p', { className: 'mono hint pc-info' });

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
    const paintPickers = () => {
      if (mode === 'class') {
        const present = new Set(points ? Array.from(points.cls, classGroup) : LAYER_ORDER);
        pickers.replaceChildren(...LAYER_ORDER.filter(g => present.has(g)).map(g => picker(g, GROUP_LABEL[g])));
      } else {
        pickers.replaceChildren(picker('low', 'Low'), picker('high', 'High'));
      }
    };

    const modeSeg = segment<ColorMode>([{ label: 'Height', value: 'height' }, { label: 'Class', value: 'class' }, { label: 'Intensity', value: 'intensity' }], (v) => {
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

    const controls = el('div', { className: 'pc-controls' },
      el('div', { className: 'cap sec', text: 'Colour by' }), modeSeg.node, pickers,
      slider('Height exaggeration', 1, 8, exag, (v) => { exag = v; scene?.setExaggeration(v); }, (v) => `${v}×`),
      el('div', { className: 'pc-toggles' }, sliceBtn, explodeBtn), sliceCtl, legend, info,
      el('p', { className: 'hint', text: 'Public 3DEP lidar points.' }));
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
      el('div', { className: 'page-head pc-head' }, back, el('div', { className: 'pc-title' }, el('span', { className: 'cap page-kicker', text: '3D · USGS 3DEP' }), el('span', { className: 'pc-label', text: label }))),
      status,
      bottom));

    void (async () => {
      const onProgress = (done: number, total: number) => { if (!closed) status.textContent = `Reading points · ${done} of ${total} tiles`; };
      const r = await (sizeM === undefined ? deps.load(lat, lng, onProgress) : deps.load(lat, lng, onProgress, sizeM));
      if (closed) return;
      if ('error' in r) { status.textContent = ERRORS[r.error] ?? ERRORS.unavailable; return; }
      points = r.data;
      const sliceAt = sliceCtl.querySelector<HTMLInputElement>('input');
      if (sliceAt) { sliceAt.min = String(-points.boxM / 2); sliceAt.max = String(points.boxM / 2); }
      const s = await deps.createScene(canvasHost);
      if (closed) { s.dispose(); return; }
      scene = s;
      status.remove();
      s.setInset(coveredPx());
      s.setPoints(points);
      paintPickers();
      recolor();
      s.setExaggeration(exag);
      s.setSlice({ ...slice });
      s.setExploded(exploded);
      info.textContent = `${points.n.toLocaleString('en-US')} points · USGS 3DEP ${points.year || ''} · ${points.boxM} m box · post marks the ${label === 'Map centre' ? 'map centre' : 'spot'}`.replace('  ', ' ');
      const present = new Set(Array.from(points.cls, classGroup));
      legend.textContent = `Bottom to top: ${LAYER_ORDER.filter(g => present.has(g)).map(g => GROUP_LABEL[g]).join(' · ')}`;
    })();

    return () => { closed = true; insetObserver?.disconnect(); scene?.dispose(); scene = null; };
  };

  store.subscribe(render);
  render(store.get());
}
