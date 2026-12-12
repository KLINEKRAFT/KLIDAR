import type { AppState, Store } from '../state/store';
import { SITE_KINDS, EXACT_M, type NewSite } from '../data/knownSites';
import { defaultService, refreshSites, type SitesService } from '../data/service';
import { webUrl } from '../data/importSites';
import { el, tapTarget } from './dom';
import { mountSheet } from './sheet';
import { showToast } from './toast';

/** Add or edit one known site. Opened by a long-press on the map or by tapping a site. */
export function mountSiteSheet(root: HTMLElement, store: Store<AppState>, svc: SitesService = defaultService()): void {
  mountSheet(root, store, 'site', body => {
    const d = store.get().siteDraft ?? { lat: 0, lng: 0 };
    const editing = !!d.id;
    const title = el('div', { className: 'sheet-title' }, el('h2', { text: editing ? 'Known site' : 'Add known site' }));
    const where = el('div', { className: 'mono hint', text: `${d.lat.toFixed(5)}, ${d.lng.toFixed(5)}${d.precision_m && d.precision_m > EXACT_M ? ` · ±${Math.round(d.precision_m / 1000 * 10) / 10} km` : ''}` });

    if (!store.get().account) {
      body.append(title, where, el('p', { className: 'hint', text: 'Sign in from Settings to save sites.' }));
      return () => {};
    }

    const name = el('input', { className: 'field', attrs: { name: 'name', placeholder: 'Name', 'aria-label': 'Name' } });
    name.value = d.name ?? '';
    const kind = el('select', { className: 'field', attrs: { name: 'kind', 'aria-label': 'Kind' } },
      ...SITE_KINDS.map(k => el('option', { text: k[0].toUpperCase() + k.slice(1), attrs: { value: k } })));
    kind.value = d.kind ?? 'other';
    const notes = el('textarea', { className: 'field', attrs: { name: 'notes', placeholder: 'Notes and source', rows: '3', 'aria-label': 'Notes' } });
    notes.value = d.notes ?? '';
    const test = el('input', { attrs: { type: 'checkbox', name: 'is_test' } });
    test.checked = d.is_test ?? (d.precision_m ?? EXACT_M) <= EXACT_M;
    const save = tapTarget(el('button', { className: 'accent cap', text: 'Save' }));
    const del = tapTarget(el('button', { className: 'outline cap', text: 'Delete' }));

    const done = async () => { await refreshSites(store, svc); store.set({ sheet: 'none', siteDraft: null }); };
    save.addEventListener('click', async () => {
      const n = name.value.trim();
      if (!n) { showToast('Give the site a name'); return; }
      const fields = { name: n, kind: kind.value as NewSite['kind'], notes: notes.value.trim() || null, is_test: test.checked };
      const r = editing
        ? await svc.update(d.id!, fields)
        : await svc.add([{ ...fields, lat: d.lat, lng: d.lng, precision_m: EXACT_M }]);
      if (!('data' in r)) { showToast('Could not save. Try again.'); return; }
      await done();
    });
    del.addEventListener('click', async () => {
      const r = await svc.remove(d.id!);
      if (!('data' in r)) { showToast('Could not delete. Try again.'); return; }
      await done();
    });

    const profileBtn = d.ext_id && /^US-\d{3}$/i.test(d.ext_id) ? tapTarget(el('button', { className: 'outline cap', text: 'View profile' })) : null;
    profileBtn?.addEventListener('click', () => store.set({ sheet: 'none', siteDraft: null, page: { name: 'site', slug: d.ext_id!.toLowerCase() } }));
    const links = [d.source_url, d.source_url2].map(webUrl).filter(Boolean).map(u => el('a', { className: 'mono hint src-link', text: u!, attrs: { href: u!, target: '_blank', rel: 'noopener noreferrer' } }));
    body.append(
      title, where,
      name, kind, notes,
      el('label', { className: 'ctx-row' }, el('span', { text: 'Use in scan accuracy test' }), test),
      ...links,
      el('div', { className: 'acct-row' }, save, editing ? del : '', profileBtn ?? ''),
    );
    return () => {};
  });
}
