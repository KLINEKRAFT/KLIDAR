import { altLine, measureLine } from '../scan/altText.js';
import type { AppState, Candidate, Store } from '../state/store';
import { el, tapTarget } from './dom';
import { icon } from './icons';
import { showToast } from './toast';
import { prefersReducedMotion } from './scramble';
import { frame, drawOnce } from './aug';
import type { FindsService } from '../notebook/service';
import { createFindsService } from '../notebook/service';
import { refreshFinds } from '../notebook/sync';
import { ENGINE_VERSION } from '../scan/pipeline';
import { findNumber, notebookError } from '../notebook/types';

let sharedFinds: FindsService | undefined;
export const defaultFinds = () => (sharedFinds ??= createFindsService());

/** Candidate ids with a save in flight; survives card re-renders. */
const saving = new Set<string>();

function card(c: Candidate, store: Store<AppState>, svc: FindsService): HTMLElement {
  const head = el('div', { className: 'cand-head' },
    el('span', { className: 'cap', text: c.id }),
    c.recorded ? el('span', { className: 'cap sample', text: 'Already recorded' }) : '',
    el('span', { className: 'mono cand-score', text: String(c.score) }));
  const saved = !!c.findId;
  const save = tapTarget(el('button', { className: `${saved ? 'outline' : 'accent'} cap cand-act` }, icon('bookmark'), saved ? `Saved · ${c.findNumber}` : 'Save'));
  if (saving.has(c.id)) save.setAttribute('disabled', '');
  const three = tapTarget(el('button', { className: 'outline cap cand-act' }, icon('box'), '3D'));
  three.addEventListener('click', () => store.set({ page: { name: 'points', lat: c.lat, lng: c.lng, label: `${c.id} · ${c.title}` } }));
  const article = frame(el('article', { className: 'panel cand' },
    head,
    el('h2', { className: 'cand-title', text: c.title }),
    el('div', { className: 'mono cand-meas', text: measureLine(c.alt, c.diameterM, c.riseM, c.kind) }),
    el('p', { className: 'cand-alt', text: altLine(c.alt, c.kind) }),
    el('p', { className: 'mono cand-ev', text: c.evidence.slice(2, 5).join(' · ') || c.evidence.join(' · ') }),
    el('div', { className: 'cand-acts' }, save, three)));
  save.addEventListener('click', async () => { if (await saveCandidate(c, store, svc, save)) void drawOnce(article); });
  // Tapping the card itself (not its buttons) opens candidate detail.
  article.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    store.set({ candidateId: c.id, sheet: 'candidate' });
  });
  return article;
}

/**
 * Save a candidate as a find, or open the find when it is already saved.
 * Shared by the card and candidate detail. Resolves true when a new find was saved.
 */
export async function saveCandidate(c: Candidate, store: Store<AppState>, svc: FindsService, button?: HTMLElement): Promise<boolean> {
  if (c.findId) { store.set({ findId: c.findId, sheet: 'find' }); return false; }
  if (!store.get().account) { showToast('Sign in from Settings to save finds'); return false; }
  if (saving.has(c.id)) return false;
  saving.add(c.id);
  button?.setAttribute('disabled', '');
  const r = await svc.save(c, ENGINE_VERSION).finally(() => saving.delete(c.id));
  button?.removeAttribute('disabled');
  if (!('data' in r)) { showToast(r.error === 'signed-out' ? 'Sign in from Settings to save finds' : notebookError(r.error, 'Could not save. Try again.')); return false; }
  const n = findNumber(r.data);
  store.set({ candidates: store.get().candidates.map((x) => (x.id === c.id ? { ...x, findId: r.data.id, findNumber: n } : x)) });
  showToast(`Saved as ${n}`);
  await refreshFinds(store, svc);
  return true;
}

export function mountDock(root: HTMLElement, store: Store<AppState>, svc: FindsService = defaultFinds()): void {
  const scan = tapTarget(el('button', { className: 'accent cap scan-btn' }, icon('scan'), 'Scan view'));
  scan.addEventListener('click', () => window.dispatchEvent(new CustomEvent('klidar:scan')));
  const dock = el('div', { className: 'dock' });
  root.append(scan, dock);

  // The Scan button sits just above the dock, so it follows the dock's real height: a card with
  // a long title or an extra evidence line is taller than the default.
  const track = () => { if (dock.offsetHeight) document.documentElement.style.setProperty('--dock-h', `${dock.offsetHeight}px`); };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(track).observe(dock);

  let lastKey = '';
  let lastList: AppState['candidates'] | null = null;
  const render = (s: AppState) => {
    const n = s.candidates.length;
    const index = Math.min(Math.max(s.dock.index, 0), Math.max(n - 1, 0));
    const key = `${n}|${s.dock.expanded}|${index}|${s.candidates.map(c => c.id + (c.findId ?? '')).join()}`;
    // A new scan can return the same ids in the same number, so the list itself is compared too.
    if (key === lastKey && s.candidates === lastList) return;
    lastKey = key;
    lastList = s.candidates;
    root.classList.toggle('expanded', s.dock.expanded && n > 0);
    dock.replaceChildren();
    if (n === 0) return;

    if (!s.dock.expanded) {
      const top = s.candidates.reduce((a, b) => (b.score > a.score ? b : a));
      const bar = frame(el('button', { className: 'panel dock-bar', attrs: { 'aria-label': 'Show candidates' } },
        el('span', { className: 'dock-count mono', text: String(n) }),
        el('span', { className: 'dock-text' },
          el('span', { className: 'dock-title', text: `${n} candidate${n === 1 ? '' : 's'} in view` }),
          el('span', { className: 'cap', text: `Top · ${top.id} · ${top.score}` })),
        icon('chevronUp')));
      bar.addEventListener('click', () => store.set({ dock: { expanded: true, index: 0 } }));
      dock.append(tapTarget(bar));
      return;
    }

    const track = el('div', { className: 'dock-track' }, ...s.candidates.map((c) => card(c, store, svc)));
    track.addEventListener('scroll', () => {
      const first = track.firstElementChild as HTMLElement | null;
      const step = first ? first.offsetWidth + 8 : 0;
      if (!step) return;
      const i = Math.round(track.scrollLeft / step);
      if (i !== store.get().dock.index) { lastKey = `${n}|true|${i}|${s.candidates.map(c => c.id + (c.findId ?? '')).join()}`; store.set({ dock: { expanded: true, index: i } }); paintPager(i); }
    }, { passive: true });

    const pager = el('div', { className: 'dock-pager' });
    const squares = s.candidates.map((_, i) => {
      const b = tapTarget(el('button', { attrs: { 'data-pager': '', 'data-i': String(i), 'aria-label': `Candidate ${i + 1}` } }, el('i')));
      b.addEventListener('click', () => {
        store.set({ dock: { expanded: true, index: i } });
        const target = track.children[i] as HTMLElement | undefined;
        target?.scrollIntoView?.({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', inline: 'start', block: 'nearest' });
      });
      return b;
    });
    const paintPager = (i: number) => squares.forEach((b, k) => b.classList.toggle('on', k === i));
    paintPager(index);
    const collapse = tapTarget(el('button', { className: 'dock-collapse', attrs: { 'aria-label': 'Collapse candidates' } }, icon('chevronDown')));
    collapse.addEventListener('click', () => store.set({ dock: { expanded: false, index } }));
    pager.append(...squares, collapse);
    dock.append(track, pager);
    requestAnimationFrame?.(() => (track.children[index] as HTMLElement | undefined)?.scrollIntoView?.({ inline: 'start', block: 'nearest' }));
  };
  store.subscribe(render);
  render(store.get());
}
