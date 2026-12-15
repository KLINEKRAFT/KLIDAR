// "My point cloud" in Layers: pick a COPC file, fly to it, or remove it. The file is read in place on this device.
import type { AppState, Store } from '../state/store';
import { adoptOwnFile, OWN_ERROR_TEXT, removeOwnFile } from '../pointcloud/ownFile';
import { el, tapTarget } from './dom';

export function ownCloudRow(store: Store<AppState>): { node: HTMLElement; update(s: AppState): void } {
  const meta = el('div', { className: 'mono hint own-meta' });
  const input = el('input', { attrs: { type: 'file', accept: '.laz', hidden: '', 'aria-label': 'Choose a point cloud file' } });
  const choose = tapTarget(el('button', { className: 'outline cap', text: 'Choose a file' }));
  const msg = el('p', { className: 'hint own-msg', attrs: { role: 'status' } });
  const fly = tapTarget(el('button', { className: 'outline cap detail-btn', text: 'Fly to file' }));
  const remove = tapTarget(el('button', { className: 'outline cap detail-btn', text: 'Remove' }));
  const actions = el('div', { className: 'detail-actions' }, fly, remove);
  const node = el('div', { className: 'own-cloud' },
    el('div', { className: 'ctx-row' }, el('div', {}, el('div', { text: 'Point cloud file' }), meta), choose),
    msg, actions, input);

  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0] ?? null;
    if (!file) return;
    node.setAttribute('aria-busy', 'true');
    msg.textContent = '';
    try {
      const err = await adoptOwnFile(store, file);
      msg.textContent = err ? OWN_ERROR_TEXT[err] : '';
    } finally {
      // The same file can be picked again after a refusal.
      try { input.value = ''; } catch { /* not resettable */ }
      node.removeAttribute('aria-busy');
    }
  });
  fly.addEventListener('click', () => {
    const c = store.get().ownCloud;
    if (!c) return;
    const [w, s, e, n] = c.bounds;
    window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { lng: (w + e) / 2, lat: (s + n) / 2, zoom: 15 } }));
    if (store.get().sheet === 'layers') store.set({ sheet: 'none' });
  });
  remove.addEventListener('click', () => { msg.textContent = ''; removeOwnFile(store); });

  return {
    node,
    update(s) {
      const c = s.ownCloud;
      meta.textContent = c ? `${c.name} · ${c.points.toLocaleString('en-US')} points` : 'COPC .copc.laz · read on this device';
      actions.toggleAttribute('hidden', !c);
      fly.toggleAttribute('hidden', !c);
      remove.toggleAttribute('hidden', !c);
    },
  };
}
