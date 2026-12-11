import type { AppState, Store } from '../state/store';
import { THEMES, type ThemeId } from '../theme/themes';
import { applyTheme } from '../theme/apply';
import { defaultService, refreshSites, type SitesService } from '../data/service';
import { parseImport } from '../data/importSites';
import { el, tapTarget } from './dom';
import { mountSheet, segment } from './sheet';
import { showToast } from './toast';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function mountSettings(root: HTMLElement, store: Store<AppState>, svc: SitesService = defaultService()): void {
  mountSheet(root, store, 'settings', body => {
    const tiles = (Object.keys(THEMES) as ThemeId[]).map(id => {
      const t = THEMES[id];
      const b = el('button', { className: 'theme-tile outline', attrs: { 'aria-pressed': 'false' } },
        el('span', { className: 'swatch', style: { background: `linear-gradient(90deg, ${t.bg} 60%, ${t.accent} 0)` } }),
        t.name);
      b.addEventListener('click', () => {
        applyTheme(id);
        store.set({ theme: id });
      });
      return { id, b };
    });
    const units = segment<'ft' | 'm'>([{ label: 'Feet', value: 'ft' }, { label: 'Meters', value: 'm' }], v => store.set({ units: v }));

    // Account and known sites
    const account = el('div', { className: 'acct' });
    const email = el('input', { className: 'field', attrs: { type: 'email', placeholder: 'Email', autocomplete: 'email', 'aria-label': 'Email' } });
    const password = el('input', { className: 'field', attrs: { type: 'password', placeholder: 'Password', autocomplete: 'current-password', 'aria-label': 'Password' } });
    const send = tapTarget(el('button', { className: 'accent cap', text: 'Sign in' }));
    send.addEventListener('click', async () => {
      const v = email.value.trim();
      if (!v || !password.value) { showToast('Enter your email and password'); return; }
      const r = await svc.signIn(v, password.value);
      if (!('data' in r)) { showToast(r.error === 'offline' ? 'Cannot reach the server. Try again.' : 'Email or password is not right'); return; }
      password.value = '';
      await refreshSites(store, svc);
    });
    const signOut = tapTarget(el('button', { className: 'outline cap', text: 'Sign out' }));
    signOut.addEventListener('click', async () => {
      await svc.signOut();
      store.set({ account: null, knownSites: [] });
    });
    const who = el('span', { className: 'mono hint' });
    const count = el('span', {});
    const file = el('input', { attrs: { type: 'file', accept: '.csv,.tsv,.txt,.geojson,.json', 'aria-label': 'Import sites file' } });
    file.hidden = true;
    const importBtn = tapTarget(el('button', { className: 'outline cap', text: 'Import' }));
    importBtn.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      const { sites, errors } = parseImport(await readText(f), f.name);
      file.value = '';
      if (!sites.length) { showToast(errors[0] ?? 'No sites found in that file'); return; }
      const r = await svc.add(sites);
      if (!('data' in r)) { showToast(r.error === 'signed-out' ? 'Sign in first' : 'Could not save. Try again.'); return; }
      await refreshSites(store, svc);
      showToast(`Imported ${plural(sites.length, 'site')}${errors.length ? ` · ${plural(errors.length, 'row')} skipped` : ''}`);
    });
    const accuracy = tapTarget(el('button', { className: 'outline cap', text: 'Scan accuracy' }));
    accuracy.addEventListener('click', () => store.set({ sheet: 'accuracy' }));

    const renderAccount = (s: AppState) => {
      if (!svc.configured) {
        account.replaceChildren(el('p', { className: 'hint', text: 'Known sites are not set up in this build.' }));
        return;
      }
      if (!s.account) {
        account.replaceChildren(
          el('p', { className: 'hint', text: 'Sign in to keep your private list of known sites. The 19 public sites are built in and need no sign-in.' }),
          email, password,
          el('div', { className: 'acct-row' }, send));
        return;
      }
      who.textContent = s.account.email;
      count.textContent = plural(s.knownSites.length, 'known site');
      account.replaceChildren(
        el('div', { className: 'ctx-row' }, who, signOut),
        el('div', { className: 'ctx-row' }, count, el('span', { className: 'acct-acts' }, importBtn, accuracy)),
        el('p', { className: 'hint', text: 'Long-press the map to add a site. Your sites are visible only to you. The 19 public sites are built in: open Sites on the map, no import needed. Import is for your own extra research.' }),
        file);
    };

    const notebook = tapTarget(el('button', { className: 'accent cap', text: 'Notebook' }));
    notebook.addEventListener('click', () => store.set({ sheet: 'none', page: { name: 'notebook' } }));
    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Settings' })),
      el('div', { className: 'acct-row' }, notebook),
      el('div', { className: 'cap sec', text: 'Known sites' }),
      account,
      el('div', { className: 'cap sec', text: 'Color scheme' }),
      el('div', { className: 'theme-grid' }, ...tiles.map(t => t.b)),
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Units' }), units.node),
      el('div', { className: 'ctx-row' }, el('span', { text: 'About' }), el('span', { className: 'mono hint', text: 'KLIDAR v0.2' })),
    );

    let lastKey = '';
    return s => {
      tiles.forEach(t => {
        t.b.setAttribute('aria-pressed', String(t.id === s.theme));
        t.b.classList.toggle('accent', t.id === s.theme);
        t.b.classList.toggle('outline', t.id !== s.theme);
      });
      units.set(s.units);
      const key = `${s.account?.email ?? ''}|${s.knownSites.length}`;
      if (key !== lastKey) { lastKey = key; renderAccount(s); }
    };
  });
}

/** Read a picked file as text (FileReader works everywhere the app runs). */
function readText(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ''));
    r.onerror = () => reject(r.error);
    r.readAsText(f);
  });
}
