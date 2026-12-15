import type { AppState, Store } from '../state/store';
import { THEMES, type ThemeId } from '../theme/themes';
import { applyTheme } from '../theme/apply';
import { defaultService, refreshSites, type SitesService } from '../data/service';
import { parseImport, planImport, updateFields } from '../data/importSites';
import { el, tapTarget } from './dom';
import { mountSheet, segment } from './sheet';
import { showToast } from './toast';
import { loadPrefs, savePrefs, SENSITIVITY, type CoordFormat, type Sensitivity } from '../state/prefs';
import { ENGINE_VERSION } from '../scan/pipeline';
import { clearCaches, forgetRecentTiles } from './cache';
import { forgetRecent } from './recent';
import { version } from '../../package.json';

export interface SettingsDeps {
  /** Clears cached tiles and the last scan grid; resolves with the number of caches removed. */
  clearCache?: () => Promise<number>;
}

/** A sign-in failure in plain words. The server's own messages are not shown. */
function signInError(e: string): string {
  if (e === 'offline') return 'Cannot reach the server. Try again.';
  if (/invalid.*credentials/i.test(e)) return 'Email or password is not right';
  if (/rate limit|too many/i.test(e)) return 'Too many tries. Wait a minute, then try again.';
  if (/not confirmed/i.test(e)) return 'This email has not been confirmed yet. Check your inbox.';
  return 'Could not sign in. Try again.';
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function mountSettings(root: HTMLElement, store: Store<AppState>, svc: SitesService = defaultService(), deps: SettingsDeps = {}): void {
  const clearCache = deps.clearCache ?? clearCaches;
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
    const coords = segment<CoordFormat>([{ label: 'Decimal', value: 'dec' }, { label: 'DMS', value: 'dms' }, { label: 'UTM', value: 'utm' }], v => {
      store.set({ coordFormat: v });
      savePrefs({ ...loadPrefs(), coordFormat: v });
    });
    const sens = segment<Sensitivity>([{ label: 'Fewer', value: 'low' }, { label: 'Normal', value: 'normal' }, { label: 'More', value: 'high' }], v => {
      store.set({ sensitivity: v });
      savePrefs({ ...loadPrefs(), sensitivity: v });
    });
    const sensNote = el('p', { className: 'mono hint' });
    const sources = el('p', { className: 'mono hint' });
    const clear = tapTarget(el('button', { className: 'outline cap', text: 'Clear cache' }));
    clear.addEventListener('click', async () => {
      clear.setAttribute('disabled', '');
      await clearCache().catch(() => 0);
      forgetRecent();
      clear.removeAttribute('disabled');
      showToast('Cache cleared. Tiles reload as you move the map.');
    });
    const laws = tapTarget(el('button', { className: 'outline cap wide', text: 'Laws and reporting' }));
    laws.addEventListener('click', () => store.set({ sheet: 'laws' }));

    // Account and known sites
    const account = el('div', { className: 'acct' });
    const email = el('input', { className: 'field', attrs: { type: 'email', placeholder: 'Email', autocomplete: 'email', 'aria-label': 'Email' } });
    const password = el('input', { className: 'field', attrs: { type: 'password', placeholder: 'Password', autocomplete: 'current-password', 'aria-label': 'Password' } });
    const send = tapTarget(el('button', { className: 'accent cap', text: 'Sign in' })) as HTMLButtonElement;
    const signIn = async () => {
      if (send.disabled) return;
      const v = email.value.trim();
      if (!v || !password.value) { showToast('Enter your email and password'); return; }
      // One request at a time: repeat taps would otherwise each sign in.
      send.disabled = true;
      const r = await svc.signIn(v, password.value);
      send.disabled = false;
      if (!('data' in r)) { showToast(signInError(r.error)); return; }
      password.value = '';
      await refreshSites(store, svc);
    };
    send.addEventListener('click', () => void signIn());
    // The keyboard's Go key.
    for (const f of [email, password]) f.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); void signIn(); } });
    const signOut = tapTarget(el('button', { className: 'outline cap', text: 'Sign out' }));
    signOut.addEventListener('click', async () => {
      await svc.signOut();
      void forgetRecentTiles();
      forgetRecent();
      store.set({ account: null, knownSites: [] });
    });
    const who = el('span', { className: 'mono hint' });
    const count = el('span', {});
    const file = el('input', { attrs: { type: 'file', accept: '.csv,.tsv,.txt,.geojson,.json', 'aria-label': 'Import sites file' } });
    file.hidden = true;
    const known = tapTarget(el('button', { className: 'outline cap', text: 'List', attrs: { 'aria-label': 'Known sites list' } }));
    known.addEventListener('click', () => store.set({ sheet: 'none', page: { name: 'known' } }));
    const importBtn = tapTarget(el('button', { className: 'outline cap', text: 'Import' }));
    importBtn.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      if (!f) return;
      const { sites, errors, columns } = parseImport(await readText(f), f.name);
      file.value = '';
      if (!sites.length) { showToast(errors[0] ?? 'No sites found in that file'); return; }
      // Read the saved list fresh so a repeat import updates rows instead of adding them twice.
      const have = await svc.list();
      if (!('data' in have)) { showToast(have.error === 'signed-out' ? 'Sign in first' : 'Could not save. Try again.'); return; }
      const { add, update } = planImport(have.data, sites);
      const results = [
        ...(add.length ? [await svc.add(add)] : []),
        // An update writes only the columns the file had, and never clears a stored engine result.
        ...await Promise.all(update.map(({ id, patch }) => svc.update(id, updateFields(patch, columns)))),
      ];
      await refreshSites(store, svc);
      if (results.some((r) => !('data' in r))) { showToast('Could not save every row. Import the file again.'); return; }
      const skipped = errors.length ? plural(errors.length, 'row') + ' skipped' : '';
      const parts = add.length
        ? [`Imported ${plural(add.length, 'site')}`, update.length ? `${update.length} updated` : '', skipped]
        : [`Updated ${plural(update.length, 'site')}`, skipped];
      showToast(parts.filter(Boolean).join(' · '));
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
          el('p', { className: 'hint', text: 'Sign in to keep your private list of known sites. The public Earthworks sites are built in and need no sign-in.' }),
          email, password,
          el('div', { className: 'acct-row' }, send));
        return;
      }
      who.textContent = s.account.email;
      count.textContent = plural(s.knownSites.length, 'known site');
      account.replaceChildren(
        el('div', { className: 'ctx-row' }, who, signOut),
        el('div', { className: 'ctx-row' }, count, el('span', { className: 'acct-acts' }, known, importBtn, accuracy)),
        el('p', { className: 'hint', text: 'Long-press the map to add a site. Your sites are visible only to you. The public Earthworks sites are built in: open Sites on the map, no import needed. Import is for your own extra research.' }),
        file);
    };

    const notebook = tapTarget(el('button', { className: 'accent cap', text: 'Notebook' }));
    notebook.addEventListener('click', () => store.set({ sheet: 'none', page: { name: 'notebook' } }));
    const hunts = tapTarget(el('button', { className: 'outline cap', text: 'Hunts' }));
    hunts.addEventListener('click', () => store.set({ sheet: 'none', page: { name: 'hunts' } }));
    const offline = tapTarget(el('button', { className: 'outline cap', text: 'Offline areas' }));
    offline.addEventListener('click', () => store.set({ sheet: 'offline' }));
    body.append(
      el('div', { className: 'sheet-title' }, el('h2', { text: 'Settings' })),
      el('div', { className: 'acct-row' }, notebook, hunts, offline),
      el('div', { className: 'cap sec', text: 'Known sites' }),
      account,
      el('div', { className: 'cap sec', text: 'Color scheme' }),
      el('div', { className: 'theme-grid' }, ...tiles.map(t => t.b)),
      el('div', { className: 'scale-row' }, el('span', { className: 'cap', text: 'Units' }), units.node),
      el('div', { className: 'cap sec', text: 'Coordinates' }), coords.node,
      el('div', { className: 'cap sec', text: 'Scan sensitivity' }), sens.node, sensNote,
      el('div', { className: 'cap sec', text: 'Data sources' }), sources,
      el('p', { className: 'hint', text: 'Streams, ponds and reservoirs from the USGS National Hydrography Dataset. Scans also look for pond water in the lidar itself, so a rise at a pond edge reads as a likely pond dam or spoil. In Oklahoma, scans check Oklahoma Corporation Commission well records too, so rises on mapped oil and gas well pads score lower. Only the scanned box is sent.' }),
      el('div', { className: 'cap sec', text: 'Cache' }),
      el('div', { className: 'ctx-row' }, el('span', { className: 'hint', text: 'Map tiles, the last scan and recent searches. Offline areas are kept.' }), clear),
      el('div', { className: 'acct-row' }, laws),
      el('div', { className: 'cap sec', text: 'About' }),
      el('div', { className: 'ctx-row' }, el('span', { className: 'mono', text: `KLIDAR v${version}` }), el('span', { className: 'mono hint', text: `Engine ${ENGINE_VERSION}` })),
    );

    let lastKey = '';
    return s => {
      tiles.forEach(t => {
        t.b.setAttribute('aria-pressed', String(t.id === s.theme));
        t.b.classList.toggle('accent', t.id === s.theme);
        t.b.classList.toggle('outline', t.id !== s.theme);
      });
      units.set(s.units);
      coords.set(s.coordFormat);
      sens.set(s.sensitivity);
      sensNote.textContent = `Keeps candidates with score ${SENSITIVITY[s.sensitivity]}+. Applies to the next scan.`;
      sources.textContent = s.lastSources === null ? 'No scan yet. Scans read USGS 3DEP 1 m DEMs.'
        : s.lastSources.length ? `Last scan: USGS 3DEP 1 m · ${s.lastSources.join(', ')}` : 'Last scan: USGS 3DEP 1 m';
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
