import { altLine, measureLine } from '../scan/altText.js';
import { RIDGE_ALT } from '../scan/ridges.js';
import type { AppState, Store } from '../state/store';
import { lineAround } from '../profile/profileTool';
import { el, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';
import { mountSheet, segment } from '../ui/sheet';
import { showToast } from '../ui/toast';
import { defaultFinds } from '../ui/dock';
import type { FindsService } from './service';
import { refreshFinds } from './sync';
import { bearingDeg, compassPoint, distanceM, formatDistance } from '../field/geo';
import { resizePhoto, type Resized } from '../field/photo';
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
export interface FindSheetDeps { resize?: (file: File) => Promise<Resized | null> }

/** Straight-line distance and direction from the phone to a find, when location is on. */
function directionRow(f: Find): { node: HTMLElement; update: (s: AppState) => void } {
  const arrow = el('span', { className: 'dir-arrow', attrs: { 'aria-hidden': 'true' } }, icon('arrowUp'));
  const text = el('span', { className: 'mono' });
  const note = el('span', { className: 'hint' });
  const node = el('div', { className: 'direction' }, arrow, el('span', { className: 'dir-text' }, text, note));
  let key = '';
  const update = (s: AppState) => {
    const fix = s.gps.on ? s.gps.fix : null;
    const k = fix ? `${fix.lat},${fix.lng},${fix.accuracy},${s.gps.heading},${s.units}` : `off:${s.gps.status}`;
    if (k === key) return;
    key = k;
    node.classList.toggle('off', !fix);
    if (!fix) {
      text.textContent = '';
      note.textContent = s.gps.on ? 'Finding your position…' : 'Turn on My location to see distance and direction.';
      return;
    }
    const b = bearingDeg(fix, f);
    text.textContent = `${formatDistance(distanceM(fix, f), s.units)} ${compassPoint(b)} · ${Math.round(b)}°`;
    note.textContent = `Straight line, not a route · GPS ±${formatDistance(fix.accuracy, s.units)}`;
    // Point the arrow relative to where the phone faces; with no compass it points relative to north.
    arrow.style.transform = `rotate(${Math.round(b - (s.gps.heading ?? 0))}deg)`;
    arrow.classList.toggle('north-up', s.gps.heading === null);
  };
  return { node, update };
}

export function mountFindSheet(root: HTMLElement, store: Store<AppState>, svc: FindsService = defaultFinds(), deps: FindSheetDeps = {}): void {
  const resize = deps.resize ?? resizePhoto;
  mountSheet(root, store, 'find', (body, onClose) => {
    const f = store.get().finds.find((x) => x.id === store.get().findId);
    if (!f) {
      body.append(el('div', { className: 'sheet-title' }, el('h2', { text: 'Find' })), el('p', { className: 'hint', text: 'This find is no longer in your notebook.' }));
      return () => {};
    }
    const num = findNumber(f);
    // Edits show at once; one that the server refuses is put back, so the sheet never shows a value that was not saved.
    const patch = async (p: Partial<Find>): Promise<boolean> => {
      const before = store.get().finds.find((x) => x.id === f.id);
      const prev = Object.fromEntries(Object.keys(p).map((k) => [k, before?.[k as keyof Find]])) as Partial<Find>;
      store.set({ finds: store.get().finds.map((x) => (x.id === f.id ? { ...x, ...p } : x)) });
      const r = await svc.update(f.id, p);
      if ('data' in r) return true;
      store.set({ finds: store.get().finds.map((x) => (x.id === f.id ? { ...x, ...prev } : x)) });
      showToast(notebookError(r.error, 'Could not save. Try again.'));
      return false;
    };
    const shown = { status: f.status, confidence: f.confidence, notes: f.notes ?? '' };

    const history = el('p', { className: 'mono hint', text: `First seen ${day(f.first_seen)} · last seen ${day(f.last_seen)}` });
    void svc.sightings(f.id).then((r) => {
      if ('data' in r && r.data.length) history.textContent = `Scores ${r.data.slice(-6).map((s) => s.score).join(' → ')} · ${r.data.length} scan${r.data.length === 1 ? '' : 's'} · last seen ${day(f.last_seen)}`;
    });

    const status = segment<FindStatus>(FIND_STATUSES.map((s) => ({ label: STATUS_LABEL[s], value: s })), (v) => {
      const was = shown.status;
      shown.status = v; status.set(v);
      void patch({ status: v }).then((ok) => { if (!ok && shown.status === v) { shown.status = was; status.set(was); } });
    });
    status.set(f.status);
    const conf = segment<number>([1, 2, 3, 4, 5].map((n) => ({ label: String(n), value: n })), (v) => {
      const was = shown.confidence;
      shown.confidence = v; conf.set(v);
      // With no earlier value, -1 matches no button, which clears the row.
      void patch({ confidence: v }).then((ok) => { if (!ok && shown.confidence === v) { shown.confidence = was; conf.set(was ?? -1); } });
    });
    if (f.confidence) conf.set(f.confidence);
    const notes = el('textarea', { className: 'field', attrs: { rows: '3', placeholder: 'Notes', 'aria-label': 'Notes' } });
    notes.value = f.notes ?? '';
    // Saved on blur, and again when the sheet closes: closing it does not always blur the field first.
    const saveNotes = () => {
      const text = notes.value;
      if (text === shown.notes) return;
      const was = shown.notes;
      shown.notes = text;
      // The typed text stays in the field after a failure; only the saved marker goes back, so the next blur tries again.
      void patch({ notes: text }).then((ok) => { if (!ok && shown.notes === text) shown.notes = was; });
    };
    notes.addEventListener('blur', saveNotes);
    onClose(saveNotes);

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

    // Phone photos join the same private strip as map snapshots.
    const file = el('input', { className: 'sr-only', attrs: { type: 'file', accept: 'image/*', capture: 'environment', 'aria-label': 'Choose a photo' } }) as HTMLInputElement;
    const photo = tapTarget(el('button', { className: 'outline cap', text: 'Add photo' })) as HTMLButtonElement;
    photo.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const picked = file.files?.[0];
      file.value = '';
      if (!picked) return;
      photo.disabled = true;
      photo.textContent = 'Saving…';
      const r = await resize(picked);
      const saved = r ? await svc.addSnapshot(f.id, r.blob, { view: 'photo', width: r.width, height: r.height }) : null;
      photo.disabled = false;
      photo.textContent = 'Add photo';
      if (!r) { showToast('Could not read that photo.'); return; }
      if (saved && !('data' in saved)) { showToast(notebookError(saved.error, 'Could not save the photo. Try again.')); return; }
      showToast('Photo saved to this find');
      loadSnaps();
    });
    const dir = directionRow(f);
    dir.update(store.get());

    const snap = tapTarget(el('button', { className: 'accent cap', text: 'Snapshot' }));
    snap.addEventListener('click', () => window.dispatchEvent(new CustomEvent('klidar:snapshot', { detail: f.id })));
    const fly = tapTarget(el('button', { className: 'outline cap', text: 'Fly to' }));
    fly.addEventListener('click', () => { window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { lng: f.lng, lat: f.lat, zoom: 17 } })); store.set({ sheet: 'none', page: { name: 'map' } }); });
    const prof = tapTarget(el('button', { className: 'outline cap', text: 'Profile' }));
    prof.addEventListener('click', () => {
      const [a, b] = lineAround(f.lat, f.lng, f.diameter_m ?? 20);
      store.set({ profile: { a, b }, sheet: 'profile', page: { name: 'map' } });
    });
    const confirmRow = el('div', { className: 'acct-row' });
    const del = tapTarget(el('button', { className: 'outline cap', text: 'Delete' }));
    del.addEventListener('click', () => {
      const yes = tapTarget(el('button', { className: 'accent cap', text: 'Delete find and snapshots' })) as HTMLButtonElement;
      const no = tapTarget(el('button', { className: 'outline cap', text: 'Keep' }));
      no.addEventListener('click', () => confirmRow.replaceChildren());
      yes.addEventListener('click', async () => {
        if (yes.disabled) return;
        yes.disabled = true;
        const r = await svc.remove(f.id);
        if (!('data' in r)) { yes.disabled = false; showToast(notebookError(r.error, 'Could not delete. Try again.')); return; }
        store.set({ sheet: 'none', findId: null, candidates: store.get().candidates.map((c) => (c.findId === f.id ? { ...c, findId: undefined, findNumber: undefined } : c)) });
        await refreshFinds(store, svc);
      });
      confirmRow.replaceChildren(yes, no);
    });

    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: num }), el('span', { className: 'mono cand-score', text: String(f.score) })),
      f.last_scan_missing ? el('p', { className: 'cap find-missing', text: 'Not found in latest scan' }) : '',
      el('p', { className: 'hint', text: 'A possibility, not a confirmed site.' }),
      history,
      dir.node,
      el('p', { className: 'mono hint', text: `${f.alt === RIDGE_ALT ? measureLine(f.alt, Math.round(f.diameter_m ?? 0), f.height_m ?? 0) : `${Math.round(f.diameter_m ?? 0)} m across · rise ${(f.height_m ?? 0).toFixed(1)} m`} · ${f.lat.toFixed(5)}, ${f.lng.toFixed(5)}` }),
      el('p', { className: 'hint', text: altLine(f.alt || 'Unknown') }),
      f.evidence?.length ? el('p', { className: 'mono hint', text: f.evidence.join(' · ') }) : '',
      el('div', { className: 'cap sec', text: 'Status' }), status.node,
      el('div', { className: 'cap sec', text: 'Your confidence' }), conf.node,
      notes,
      el('div', { className: 'cap sec', text: 'Snapshots and photos' }), strip,
      el('div', { className: 'find-acts' }, snap, photo, fly, prof, del),
      file,
      confirmRow,
    );
    return dir.update;
  });
}
