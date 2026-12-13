import type { AppState, Store } from '../state/store';
import { el, tapTarget } from '../ui/dom';
import { mountSheet } from '../ui/sheet';
import { showToast } from '../ui/toast';
import { deleteArea, listAreas, saveArea, templatesFor, type OfflineArea } from './areas';
import { planZooms } from './tiles';
import { safeLocal } from '../state/storage';

type Bounds = [number, number, number, number];
export interface OfflineDeps {
  caches?: CacheStorage;
  storage?: Storage;
  fetch?: typeof fetch;
  /** The map's current bounds [west, south, east, north] and zoom. */
  getView?: () => { bounds: Bounds; zoom: number } | null;
  /** Ask the browser not to clear saved data under storage pressure. */
  persist?: () => Promise<boolean>;
}

const mb = (b: number) => `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB`;
const SAVE_ERROR: Record<string, string> = {
  'too-big': 'That view is too large to save. Zoom in.',
  storage: 'The phone ran out of space for this area. Nothing was kept.',
  cancelled: 'Cancelled. Nothing was kept.',
};

/** Save the map view's hillshade for use without signal, and manage saved areas. */
export function mountOfflineSheet(root: HTMLElement, store: Store<AppState>, deps: OfflineDeps = {}): void {
  const storage = deps.storage ?? safeLocal();
  const caches = () => deps.caches ?? globalThis.caches;
  const fetcher = deps.fetch ?? ((u: RequestInfo | URL, i?: RequestInit) => fetch(u, i));
  const getView = deps.getView ?? (() => null);
  const persist = deps.persist ?? (() => navigator.storage?.persist?.() ?? Promise.resolve(false));
  let job: AbortController | null = null;

  mountSheet(root, store, 'offline', (body, onClose) => {
    const view = getView();
    const plan = view ? planZooms(view.bounds, view.zoom) : { zMin: 0, zMax: 0, count: 0 };
    const total = view ? plan.count * templatesFor(view.bounds).length : 0;
    const estimate = el('p', { className: 'mono hint' });
    const name = el('input', { className: 'field', attrs: { type: 'text', maxlength: '60', 'aria-label': 'Area name', placeholder: 'Area name' } }) as HTMLInputElement;
    if (view) {
      const c = [(view.bounds[1] + view.bounds[3]) / 2, (view.bounds[0] + view.bounds[2]) / 2];
      name.value = `Area ${c[0].toFixed(3)}, ${c[1].toFixed(3)}`;
    }
    const save = tapTarget(el('button', { className: 'accent cap', text: 'Save this view' })) as HTMLButtonElement;
    const cancel = tapTarget(el('button', { className: 'outline cap', text: 'Cancel' }));
    const progress = el('div', { className: 'ctx-row area-progress' });
    const list = el('div', { className: 'area-list' });

    const setIdle = () => {
      progress.replaceChildren();
      save.disabled = !plan.count;
      estimate.textContent = !view ? 'The map is not ready yet.'
        : plan.count ? `About ${total.toLocaleString()} tiles · zoom ${plan.zMin} to ${plan.zMax}`
        : 'Zoom in: this view is too large to save.';
    };

    const renderList = () => {
      const areas = listAreas(storage).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
      list.replaceChildren(...(areas.length ? areas.map(row) : [el('p', { className: 'hint', text: 'No saved areas yet.' })]));
    };
    const row = (a: OfflineArea) => {
      const fly = tapTarget(el('button', { className: 'outline cap', text: 'Fly to' }));
      fly.addEventListener('click', () => {
        const [w, s, e, n] = a.bounds;
        window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { lng: (w + e) / 2, lat: (s + n) / 2, zoom: Math.min(a.zMax, 16) } }));
        store.set({ view: 'hillshade', sheet: 'none', page: { name: 'map' } });
      });
      const del = tapTarget(el('button', { className: 'outline cap', text: 'Delete' }));
      del.addEventListener('click', async () => {
        await deleteArea(a.id, { caches: caches(), storage });
        renderList();
      });
      return el('div', { className: 'area-row' },
        el('div', { className: 'area-info' }, el('span', { text: a.name }),
          el('span', { className: 'mono hint', text: `${a.tiles.toLocaleString()} tiles · ${mb(a.bytes)} · ${a.savedAt.slice(0, 10)}${a.failed ? ` · ${a.failed} missing` : ''}` })),
        el('span', { className: 'acct-acts' }, fly, del));
    };

    save.addEventListener('click', async () => {
      if (!view || !plan.count || job) return;
      if (!caches()) { showToast('This browser cannot save map areas.'); return; }
      job = new AbortController();
      save.disabled = true;
      const count = el('span', { className: 'mono', text: `Saving 0 / ${total.toLocaleString()}` });
      progress.replaceChildren(count, cancel);
      void persist().catch(() => false);
      const r = await saveArea({ name: name.value, bounds: view.bounds, zoom: view.zoom }, {
        caches: caches(), fetch: fetcher, storage, signal: job.signal,
        onProgress: (d, t) => { count.textContent = `Saving ${d.toLocaleString()} / ${t.toLocaleString()}`; },
      });
      job = null;
      setIdle();
      if ('data' in r) {
        showToast(r.data.failed ? `Saved, with ${r.data.failed} tiles missing` : 'Area saved for offline use');
        renderList();
      } else showToast(SAVE_ERROR[r.error] ?? 'Could not save this area.');
    });
    cancel.addEventListener('click', () => job?.abort());
    onClose(() => job?.abort());

    setIdle();
    renderList();
    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Offline areas' })),
      el('p', { className: 'hint', text: 'Save the base Hillshade for the map view so the map still shows without signal. Slope, the relief, sky view, openness and contour overlays, scans and 3D need a connection. Saved areas and your notebook copy stay on this phone.' }),
      el('div', { className: 'cap sec', text: 'This view' }),
      name, estimate,
      el('div', { className: 'acct-row' }, save),
      progress,
      el('div', { className: 'cap sec', text: 'Saved' }),
      list,
    );
    return () => {};
  });
}
