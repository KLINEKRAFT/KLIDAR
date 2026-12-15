import type { AppState, Store } from '../state/store';
import { engineLine, type KnownSite } from '../data/knownSites';
import { el, listItem, tapTarget } from '../ui/dom';
import { icon } from '../ui/icons';
import { frame } from '../ui/aug';

const ZOOM = 17;
const byName = (a: KnownSite, b: KnownSite) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const place = (s: KnownSite) => [s.town, s.state].filter(Boolean).join(', ');
const matches = (s: KnownSite, q: string) => [s.name, s.town, s.state, s.ext_id, s.kind].some((v) => v?.toLowerCase().includes(q));

/** Your known sites as a searchable list. Tapping a row flies the map to the site and opens its sheet. */
export function mountKnownSitesPage(root: HTMLElement, store: Store<AppState>): void {
  const host = el('div');
  root.append(host);
  // The search box outlives a redraw, so a change to the list never takes the keyboard away.
  const input = el('input', { className: 'field', attrs: { type: 'search', name: 'q', placeholder: 'Search by name or town', 'aria-label': 'Search known sites', autocomplete: 'off' } });
  let query = '';
  let lastKey = '';
  let lastSites: AppState['knownSites'] | null = null;
  let sitesKey = '';

  const render = (s: AppState) => {
    if (s.page.name !== 'known') {
      if (lastKey) { lastKey = ''; host.replaceChildren(); }
      return;
    }
    if (s.knownSites !== lastSites) { lastSites = s.knownSites; sitesKey = JSON.stringify(s.knownSites); }
    const key = `${s.account?.email ?? ''}|${sitesKey}`;
    if (key === lastKey) return;
    const opening = !lastKey;
    lastKey = key;
    const hadFocus = document.activeElement === input;
    host.replaceChildren(build(s));
    if (opening) host.querySelector<HTMLElement>('h1')?.focus();
    else if (hadFocus) input.focus();
  };

  const open = (site: KnownSite) => {
    store.set({ page: { name: 'map' }, siteDraft: { ...site }, sheet: 'site' });
    window.dispatchEvent(new CustomEvent('klidar:flyto', { detail: { lat: site.lat, lng: site.lng, zoom: ZOOM } }));
  };

  const build = (s: AppState): HTMLElement => {
    const back = tapTarget(frame(el('button', { className: 'panel btn', attrs: { 'aria-label': 'Back to map' } }, icon('chevronLeft'))));
    back.addEventListener('click', () => store.set({ page: { name: 'map' } }));
    const list = el('div', { className: 'find-list', attrs: { role: 'list' } });
    const count = el('p', { className: 'mono hint', attrs: { 'aria-live': 'polite' } });

    const row = (site: KnownSite) => {
      const facts = [site.kind, place(site), site.size_m ? `${Math.round(site.size_m)} m` : ''].filter(Boolean).join(' · ');
      const engine = engineLine(site);
      const r = frame(el('button', { className: 'panel find-row known-row' },
        el('span', { className: 'find-mid' },
          el('span', { className: 'known-name', text: site.name }),
          el('span', { className: 'mono hint', text: facts }),
          engine ? el('span', { className: 'mono hint', text: engine }) : '')));
      r.addEventListener('click', () => open(site));
      return listItem(r);
    };

    const paint = () => {
      const q = query.trim().toLowerCase();
      const shown = s.knownSites.filter((x) => !q || matches(x, q)).sort(byName);
      count.textContent = `${shown.length} of ${s.knownSites.length} known site${s.knownSites.length === 1 ? '' : 's'}`;
      list.replaceChildren(...(shown.length ? shown.map(row) : [el('p', { className: 'empty', text: s.knownSites.length ? 'No known sites match.' : 'No known sites yet. Long-press the map to add one, or import a file in Settings.' })]));
    };
    input.value = query;
    input.oninput = () => { query = input.value; paint(); };
    paint();

    const body = !s.account
      ? [el('p', { className: 'lede', text: 'Sign in from Settings to see your known sites.' })]
      : [input, count, list];
    return el('div', { className: 'page' },
      el('header', { className: 'page-head' }, back, el('span', { className: 'cap page-kicker', text: 'Private to you' })),
      el('main', { className: 'page-body', attrs: { 'aria-label': 'Known sites' } }, el('h1', { text: 'Known sites', attrs: { tabindex: '-1' } }), ...body));
  };

  store.subscribe(render);
  render(store.get());
}
