import type { AppState, Store } from '../state/store';
import { el, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';
import { mountSheet, segment } from '../ui/sheet';
import { showToast } from '../ui/toast';
import { defaultFinds } from '../ui/dock';
import type { FindsService } from './service';
import { refreshFinds } from './sync';
import { FIND_STATUSES, STATUS_LABEL, findNumber, notebookError, type Find, type FindStatus, type SnapshotWithUrl } from './types';

const day = (iso: string) => iso.slice(0, 10);

/** Full-screen view of one snapshot. */
function openImage(s: SnapshotWithUrl, label: string): void {
  const close = tapTarget(el('button', { className: 'lb-close', attrs: { 'aria-label': 'Close image viewer' } }, icon('x')));
  const box = el('div', { className: 'lightbox', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Snapshot', tabindex: '-1' } },
    el('div', { className: 'lb-top' }, el('span', { className: 'mono cap lb-count', text: label }), close),
    el('figure', { className: 'lb-fig' }, el('img', { attrs: { src: s.url, alt: `Snapshot of ${label}` } }),
      el('figcaption', {}, el('span', { className: 'cap lb-kind', text: s.view ?? '' }), el('span', { className: 'mono', text: day(s.taken_at) }))));
  const shut = () => box.remove();
  close.addEventListener('click', shut);
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') shut(); });
  document.body.append(box);
  box.focus();
}

/** One saved find: history, judgement, notes and snapshots. */
export function mountFindSheet(root: HTMLElement, store: Store<AppState>, svc: FindsService = defaultFinds()): void {
  mountSheet(root, store, 'find', (body, onClose) => {
    const f = store.get().finds.find((x) => x.id === store.get().findId);
    if (!f) {
      body.append(el('div', { className: 'sheet-title' }, el('h2', { text: 'Find' })), el('p', { className: 'hint', text: 'This find is no longer in your notebook.' }));
      return () => {};
    }
    const num = findNumber(f);
    const patch = async (p: Partial<Find>) => {
      store.set({ finds: store.get().finds.map((x) => (x.id === f.id ? { ...x, ...p } : x)) });
      const r = await svc.update(f.id, p);
      if (!('data' in r)) showToast(notebookError(r.error, 'Could not save. Try again.'));
    };

    const history = el('p', { className: 'mono hint', text: `First seen ${day(f.first_seen)} · last seen ${day(f.last_seen)}` });
    void svc.sightings(f.id).then((r) => {
      if ('data' in r && r.data.length) history.textContent = `Scores ${r.data.slice(-6).map((s) => s.score).join(' → ')} · ${r.data.length} scan${r.data.length === 1 ? '' : 's'} · last seen ${day(f.last_seen)}`;
    });

    const status = segment<FindStatus>(FIND_STATUSES.map((s) => ({ label: STATUS_LABEL[s], value: s })), (v) => { void patch({ status: v }); status.set(v); });
    status.set(f.status);
    const conf = segment<number>([1, 2, 3, 4, 5].map((n) => ({ label: String(n), value: n })), (v) => { void patch({ confidence: v }); conf.set(v); });
    if (f.confidence) conf.set(f.confidence);
    const notes = el('textarea', { className: 'field', attrs: { rows: '3', placeholder: 'Notes', 'aria-label': 'Notes' } });
    notes.value = f.notes ?? '';
    notes.addEventListener('blur', () => { if (notes.value !== (f.notes ?? '')) { f.notes = notes.value; void patch({ notes: notes.value }); } });

    const strip = el('div', { className: 'snap-strip' });
    const loadSnaps = () => void svc.snapshots(f.id).then((r) => {
      if (!('data' in r)) return;
      strip.replaceChildren(...(r.data.length ? r.data.map((s) => {
        const b = el('button', { className: 'thumb', attrs: { 'aria-label': `Open snapshot, ${s.view ?? ''}` } },
          el('img', { attrs: { src: s.url, alt: '', loading: 'lazy' } }), el('span', { className: 'cap thumb-kind', text: s.view ?? '' }));
        b.addEventListener('click', () => openImage(s, num));
        return b;
      }) : [el('p', { className: 'hint', text: 'No snapshots yet.' })]));
    });
    loadSnaps();
    const onSaved = (e: Event) => { if ((e as CustomEvent).detail === f.id) loadSnaps(); };
    window.addEventListener('klidar:snapshot-saved', onSaved);
    onClose(() => window.removeEventListener('klidar:snapshot-saved', onSaved));

    const snap = tapTarget(el('button', { className: 'accent cap', text: 'Snapshot' }));
    snap.addEventListener('click', () => window.dispatchEvent(new CustomEvent('klidar:snapshot', { detail: f.id })));
    const fly = tapTarget(el('button', { className: 'outline cap', text: 'Fly to' }));
    fly.addEventListener('click', () => { window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { lng: f.lng, lat: f.lat, zoom: 17 } })); store.set({ sheet: 'none', page: { name: 'map' } }); });
    const confirmRow = el('div', { className: 'acct-row' });
    const del = tapTarget(el('button', { className: 'outline cap', text: 'Delete' }));
    del.addEventListener('click', () => {
      const yes = tapTarget(el('button', { className: 'accent cap', text: 'Delete find and snapshots' }));
      const no = tapTarget(el('button', { className: 'outline cap', text: 'Keep' }));
      no.addEventListener('click', () => confirmRow.replaceChildren());
      yes.addEventListener('click', async () => {
        const r = await svc.remove(f.id);
        if (!('data' in r)) { showToast(notebookError(r.error, 'Could not delete. Try again.')); return; }
        store.set({ sheet: 'none', findId: null, candidates: store.get().candidates.map((c) => (c.findId === f.id ? { ...c, findId: undefined, findNumber: undefined } : c)) });
        await refreshFinds(store, svc);
      });
      confirmRow.replaceChildren(yes, no);
    });

    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: num }), el('span', { className: 'mono cand-score', text: String(f.score) })),
      f.last_scan_missing ? el('p', { className: 'cap find-missing', text: 'Not found in latest scan' }) : '',
      history,
      el('p', { className: 'mono hint', text: `${Math.round(f.diameter_m ?? 0)} m across · rise ${(f.height_m ?? 0).toFixed(1)} m · ${f.lat.toFixed(5)}, ${f.lng.toFixed(5)}` }),
      el('p', { className: 'hint', text: f.alt && f.alt !== 'Unknown' ? `Could also be: ${f.alt}.` : 'No common look-alike found.' }),
      f.evidence?.length ? el('p', { className: 'mono hint', text: f.evidence.join(' · ') }) : '',
      el('div', { className: 'cap sec', text: 'Status' }), status.node,
      el('div', { className: 'cap sec', text: 'Your confidence' }), conf.node,
      notes,
      el('div', { className: 'cap sec', text: 'Snapshots' }), strip,
      el('div', { className: 'acct-row' }, snap, fly, del),
      confirmRow,
    );
    return () => {};
  });
}
