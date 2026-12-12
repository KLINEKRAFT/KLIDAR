import type { AppState, Store } from '../state/store';
import { el, listItem, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';
import { frame } from '../ui/aug';
import { segment } from '../ui/sheet';
import { FIND_STATUSES, STATUS_LABEL, findNumber, type Find, type FindStatus } from './types';

type Sort = 'score' | 'newest';

/** The notebook: every saved find, sortable and filterable. */
export function mountNotebookPage(root: HTMLElement, store: Store<AppState>): void {
  const host = el('div');
  root.append(host);
  let sort: Sort = 'score';
  let status: FindStatus | '' = '';
  let lastKey = '';
  let lastFinds: AppState['finds'] | null = null;
  let findsKey = '';
  const render = (s: AppState) => {
    // Nothing to do while another page is showing; this runs on every state change.
    if (s.page.name !== 'notebook') {
      if (lastKey) { lastKey = ''; host.replaceChildren(); }
      return;
    }
    // The list is only serialised when the store hands over a different list.
    if (s.finds !== lastFinds) { lastFinds = s.finds; findsKey = JSON.stringify(s.finds); }
    const key = `${s.account?.email ?? ''}|${findsKey}`;
    if (key === lastKey) return;
    const opening = !lastKey;
    lastKey = key;
    host.replaceChildren(build(s));
    // Only on arrival: a later change to the finds must not pull focus away from a control in use.
    if (opening) host.querySelector<HTMLElement>('h1')?.focus();
  };

  const build = (s: AppState): HTMLElement => {
    const back = tapTarget(frame(el('button', { className: 'panel btn', attrs: { 'aria-label': 'Back to map' } }, icon('chevronLeft'))));
    back.addEventListener('click', () => store.set({ page: { name: 'map' } }));
    const list = el('div', { className: 'find-list', attrs: { role: 'list' } });
    const count = el('p', { className: 'mono hint' });
    const sortSeg = segment<Sort>([{ label: 'Score', value: 'score' }, { label: 'Newest', value: 'newest' }], (v) => { sort = v; sortSeg.set(v); paint(); });
    sortSeg.set(sort);
    const filter = el('select', { className: 'field', attrs: { name: 'status', 'aria-label': 'Status' } },
      el('option', { text: 'All statuses', attrs: { value: '' } }), ...FIND_STATUSES.map((v) => el('option', { text: STATUS_LABEL[v], attrs: { value: v } })));
    filter.value = status;
    filter.addEventListener('change', () => { status = filter.value as FindStatus | ''; paint(); });
    const exportBtn = tapTarget(el('button', { className: 'accent cap', text: 'Export' }));
    exportBtn.addEventListener('click', () => store.set({ sheet: 'export' }));

    const paint = () => {
      const finds = s.finds.filter((f) => !status || f.status === status)
        .sort((a, b) => (sort === 'score' ? b.score - a.score : b.last_seen.localeCompare(a.last_seen) || b.seq - a.seq));
      count.textContent = `${finds.length} of ${s.finds.length} finds`;
      list.replaceChildren(...(finds.length ? finds.map(row) : [el('p', { className: 'empty', text: s.finds.length ? 'No finds with this status.' : 'No saved finds yet. Scan, then tap Save on a candidate.' })]));
    };
    const row = (f: Find) => {
      const r = frame(el('button', { className: 'panel find-row' },
        el('span', { className: 'mono find-num', text: findNumber(f) }),
        el('span', { className: 'find-mid' },
          el('span', { className: 'cap', text: STATUS_LABEL[f.status] }),
          el('span', { className: 'mono hint', text: `Last seen ${f.last_seen.slice(0, 10)}${f.confidence ? ` · confidence ${f.confidence}/5` : ''}` }),
          f.last_scan_missing ? el('span', { className: 'cap find-missing', text: 'Not found in latest scan' }) : ''),
        el('span', { className: 'mono cand-score', text: String(f.score) })));
      r.addEventListener('click', () => store.set({ findId: f.id, sheet: 'find' }));
      return listItem(r);
    };
    paint();

    const body = !s.account
      ? [el('p', { className: 'lede', text: 'Sign in from Settings to keep a notebook of finds.' })]
      : [el('p', { className: 'hint', text: 'Finds are possibilities, not confirmed sites.' }), el('div', { className: 'filters' }, sortSeg.node, filter), el('div', { className: 'acct-row' }, count, exportBtn), list];
    return el('div', { className: 'page' },
      el('header', { className: 'page-head' }, back, el('span', { className: 'cap page-kicker', text: 'Private to you' })),
      el('main', { className: 'page-body', attrs: { 'aria-label': 'Notebook' } }, el('h1', { text: 'Notebook', attrs: { tabindex: '-1' } }), ...body));
  };
  store.subscribe(render);
  render(store.get());
}
