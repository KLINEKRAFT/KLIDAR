import { mountSettings } from '../../src/ui/settings';
import { mountSiteSheet } from '../../src/ui/siteSheet';
import { mountToast } from '../../src/ui/toast';
import { createStore, initialState, type AppState } from '../../src/state/store';
import type { SitesService } from '../../src/data/service';
import type { KnownSite } from '../../src/data/knownSites';

const SPIRO: KnownSite = { id: 's1', name: 'Spiro Mounds', kind: 'other', lat: 35.2, lng: -94.6, precision_m: 5550, is_test: false };

function fakeSvc(over: Partial<SitesService> = {}): SitesService {
  return {
    configured: true,
    session: vi.fn(async () => null),
    signIn: vi.fn(async () => ({ data: null })),
    signOut: vi.fn(async () => {}),
    list: vi.fn(async () => ({ data: [SPIRO] })),
    add: vi.fn(async (s: Omit<KnownSite, "id">[]) => ({ data: s.map((x, i) => ({ ...x, id: `n${i}` })) })),
    update: vi.fn(async () => ({ data: [] })),
    remove: vi.fn(async () => ({ data: null })),
    ...over,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const btn = (root: HTMLElement, label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)!;
const toasts = () => { const seen: string[] = []; window.addEventListener('klidar:toast', (e) => seen.push(String((e as CustomEvent).detail))); return seen; };

function open(state: Partial<AppState>, svc = fakeSvc()) {
  const store = createStore({ ...initialState(), ...state });
  const root = document.createElement('div');
  mountSettings(root, store, svc);
  mountSiteSheet(root, store, svc);
  return { store, root, svc };
}

test('signed out: Settings signs in with email and password, inside the app', async () => {
  const { root, svc, store } = open({ sheet: 'settings' }, fakeSvc({ session: vi.fn(async () => 'colin.ikline@gmail.com') }));
  root.querySelector<HTMLInputElement>('input[type="email"]')!.value = 'colin.ikline@gmail.com';
  root.querySelector<HTMLInputElement>('input[type="password"]')!.value = 'secret-pass';
  btn(root, 'Sign in').click();
  await vi.waitFor(() => expect(store.get().account).toEqual({ email: 'colin.ikline@gmail.com' }));
  expect(svc.signIn).toHaveBeenCalledWith('colin.ikline@gmail.com', 'secret-pass');
  expect(root.textContent).not.toContain('sign-in link');
});

test('a wrong password says so plainly', async () => {
  const seen = toasts();
  const { root } = open({ sheet: 'settings' }, fakeSvc({ signIn: vi.fn(async () => ({ error: 'Invalid login credentials' })) }));
  root.querySelector<HTMLInputElement>('input[type="email"]')!.value = 'c@x';
  root.querySelector<HTMLInputElement>('input[type="password"]')!.value = 'nope';
  btn(root, 'Sign in').click();
  await vi.waitFor(() => expect(seen).toContain('Email or password is not right'));
});

test('Settings points to the preloaded public sites', () => {
  const { root } = open({ sheet: 'settings', account: { email: 'c@x' } });
  expect(root.textContent).toContain('public Earthworks sites are built in');
});

test('signed in: shows the account, site count and sign out', async () => {
  const { root, store, svc } = open({ sheet: 'settings', account: { email: 'colin.ikline@gmail.com' }, knownSites: [SPIRO] });
  expect(root.textContent).toContain('colin.ikline@gmail.com');
  expect(root.textContent).toContain('1 known site');
  btn(root, 'Sign out').click();
  await flush();
  expect(svc.signOut).toHaveBeenCalled();
  expect(store.get().account).toBeNull();
  expect(store.get().knownSites).toEqual([]);
});

// KL-048: map tiles looked at while signed in do not stay on the phone after signing out.
test('signing out forgets the recently viewed map tiles', async () => {
  const del = vi.fn(async () => true);
  vi.stubGlobal('caches', { delete: del });
  try {
    const { root } = open({ sheet: 'settings', account: { email: 'c@x' } });
    btn(root, 'Sign out').click();
    await flush();
    expect(del).toHaveBeenCalledWith('klidar-recent-tiles');
  } finally { vi.unstubAllGlobals(); }
});

test('importing a file adds the parsed sites and reports skipped rows', async () => {
  const seen = toasts();
  const { root, store, svc } = open({ sheet: 'settings', account: { email: 'c@x' } }, fakeSvc({ session: vi.fn(async () => 'c@x') }));
  const file = root.querySelector<HTMLInputElement>('input[type="file"]')!;
  const text = 'name,lat,lng\nA,35.31402,-94.5646\n,35,-94';
  Object.defineProperty(file, 'files', { value: [new File([text], 'sites.csv')] });
  file.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(svc.add).toHaveBeenCalled());
  await vi.waitFor(() => expect(seen).toContain('Imported 1 site · 1 row skipped'));
  expect(store.get().knownSites.map((s) => s.name)).toEqual(['Spiro Mounds']); // list() refreshed
});

const importFile = (root: HTMLElement, text: string) => {
  const file = root.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(file, 'files', { value: [new File([text], 'mounds.csv')], configurable: true });
  file.dispatchEvent(new Event('change'));
};
const MOUND_ROW = 'ext_id,name,lat,lng,engine_score,engine_version\nUS-001:a,Mound A,1.50000,2.50000,67,0.8.1';
const savedMound = { ...SPIRO, id: 'm9', ext_id: 'US-001:a', precision_m: 15, engine_score: 12, engine_version: '0.7.0' };

test('importing a row whose ext_id is already saved updates it and adds nothing', async () => {
  const seen = toasts();
  const { root, svc } = open({ sheet: 'settings', account: { email: 'c@x' } }, fakeSvc({ session: vi.fn(async () => 'c@x'), list: vi.fn(async () => ({ data: [savedMound] })) }));
  importFile(root, MOUND_ROW);
  await vi.waitFor(() => expect(svc.update).toHaveBeenCalledTimes(1));
  expect(svc.update).toHaveBeenCalledWith('m9', expect.objectContaining({ name: 'Mound A', engine_score: 67, engine_version: '0.8.1' }));
  expect(svc.add).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(seen).toContain('Updated 1 site'));
});

test('a mixed import says how many were added, updated and skipped', async () => {
  const seen = toasts();
  const { root, svc } = open({ sheet: 'settings', account: { email: 'c@x' } }, fakeSvc({ session: vi.fn(async () => 'c@x'), list: vi.fn(async () => ({ data: [savedMound] })) }));
  importFile(root, `${MOUND_ROW}\nUS-001:b,Mound B,1.51000,2.51000,,0.8.1\n,1,2,,`);
  await vi.waitFor(() => expect(seen).toContain('Imported 1 site · 1 updated · 1 row skipped'));
  expect(svc.add).toHaveBeenCalledTimes(1);
});

test('a re-import with no engine columns does not wipe a stored engine result', async () => {
  const { root, svc } = open({ sheet: 'settings', account: { email: 'c@x' } }, fakeSvc({ session: vi.fn(async () => 'c@x'), list: vi.fn(async () => ({ data: [savedMound] })) }));
  importFile(root, 'ext_id,name,lat,lng\nUS-001:a,Mound A,1.50000,2.50000');
  await vi.waitFor(() => expect(svc.update).toHaveBeenCalled());
  const patch = (svc.update as ReturnType<typeof vi.fn>).mock.calls[0][1];
  expect(patch).not.toHaveProperty('engine_score');
  expect(patch).not.toHaveProperty('engine_version');
});

test('a re-import leaves alone the fields its file has no column for', async () => {
  const { root, svc } = open({ sheet: 'settings', account: { email: 'c@x' } }, fakeSvc({ session: vi.fn(async () => 'c@x'), list: vi.fn(async () => ({ data: [{ ...savedMound, kind: 'burial' as const, notes: 'mine' }] })) }));
  importFile(root, 'ext_id,name,lat,lng\nUS-001:a,Mound A,1.50000,2.50000');
  await vi.waitFor(() => expect(svc.update).toHaveBeenCalled());
  const patch = (svc.update as ReturnType<typeof vi.fn>).mock.calls[0][1];
  expect(patch).toMatchObject({ name: 'Mound A', lat: 1.5, lng: 2.5 });
  for (const k of ['kind', 'is_test', 'size_m', 'notes']) expect(patch, k).not.toHaveProperty(k);
});

test('when a save fails the import says to run it again', async () => {
  const seen = toasts();
  const { root } = open({ sheet: 'settings', account: { email: 'c@x' } }, fakeSvc({ session: vi.fn(async () => 'c@x'), list: vi.fn(async () => ({ data: [savedMound] })), update: vi.fn(async () => ({ error: 'offline' })) }));
  importFile(root, MOUND_ROW);
  await vi.waitFor(() => expect(seen).toContain('Could not save every row. Import the file again.'));
});

test('Supabase not configured says so plainly', () => {
  const { root } = open({ sheet: 'settings' }, fakeSvc({ configured: false }));
  expect(root.textContent).toContain('Known sites are not set up in this build');
});

test('the site sheet saves a new site from a long-press draft', async () => {
  const { root, store, svc } = open({ sheet: 'site', account: { email: 'c@x' }, siteDraft: { lat: 35.31402, lng: -94.5646 } });
  root.querySelector<HTMLInputElement>('input[name="name"]')!.value = 'Mound by the road';
  root.querySelector<HTMLSelectElement>('select[name="kind"]')!.value = 'house';
  btn(root, 'Save').click();
  await vi.waitFor(() => expect(svc.add).toHaveBeenCalled());
  const [[sites]] = (svc.add as ReturnType<typeof vi.fn>).mock.calls;
  expect(sites[0]).toMatchObject({ name: 'Mound by the road', kind: 'house', lat: 35.31402, lng: -94.5646, precision_m: 15, is_test: true });
  await vi.waitFor(() => expect(store.get().sheet).toBe('none'));
});

test('the site sheet edits and deletes an existing site', async () => {
  const { root, svc } = open({ sheet: 'site', account: { email: 'c@x' }, siteDraft: { ...SPIRO } });
  expect(root.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe('Spiro Mounds');
  btn(root, 'Delete').click();
  await flush();
  // The first tap only arms the button; a slip of the thumb must not delete a site.
  expect(svc.remove).not.toHaveBeenCalled();
  btn(root, 'Tap again to delete').click();
  await vi.waitFor(() => expect(svc.remove).toHaveBeenCalledWith('s1'));
});

test('a second tap on Save while the first is still saving does not add the site twice', async () => {
  let finish!: () => void;
  const add = vi.fn((s: Omit<KnownSite, 'id'>[]) => new Promise<{ data: KnownSite[] }>((r) => { finish = () => r({ data: s.map((x, i) => ({ ...x, id: `n${i}` })) }); }));
  const { root, store } = open({ sheet: 'site', account: { email: 'c@x' }, siteDraft: { lat: 35.3, lng: -94.5 } }, fakeSvc({ add: add as never }));
  root.querySelector<HTMLInputElement>('input[name="name"]')!.value = 'Rise';
  const save = btn(root, 'Save');
  save.click();
  save.click();
  await flush();
  expect(add).toHaveBeenCalledTimes(1);
  expect(save.disabled).toBe(true);
  finish();
  await vi.waitFor(() => expect(store.get().sheet).toBe('none'));
});

test('a failed save lets you try again', async () => {
  const add = vi.fn(async () => ({ error: 'offline' as const }));
  const { root } = open({ sheet: 'site', account: { email: 'c@x' }, siteDraft: { lat: 35.3, lng: -94.5 } }, fakeSvc({ add: add as never }));
  root.querySelector<HTMLInputElement>('input[name="name"]')!.value = 'Rise';
  const save = btn(root, 'Save');
  save.click();
  await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  save.click();
  await vi.waitFor(() => expect(add).toHaveBeenCalledTimes(2));
});

test('the site sheet asks to sign in first when signed out', () => {
  const { root } = open({ sheet: 'site', siteDraft: { lat: 35, lng: -94 } });
  expect(root.textContent).toContain('Sign in from Settings to save sites');
});

void mountToast;

test('a known site carrying a reference id links to its public profile', () => {
  const { root, store } = open({ sheet: 'site', account: { email: 'c@x' }, siteDraft: { ...SPIRO, ext_id: 'US-001' } });
  btn(root, 'View profile').click();
  expect(store.get().page).toEqual({ name: 'site', slug: 'us-001' });
  expect(store.get().sheet).toBe('none');
});

test('the site sheet only links http and https sources', () => {
  const { root } = open({ sheet: 'site', account: { email: 'c@x' }, siteDraft: { ...SPIRO, source_url: 'javascript:alert(1)', source_url2: 'https://ok.example/x' } });
  const hrefs = [...root.querySelectorAll<HTMLAnchorElement>('a.src-link')].map((a) => a.getAttribute('href'));
  expect(hrefs).toEqual(['https://ok.example/x']);
});

test('Enter in the password field (the keyboard Go key) signs in', async () => {
  const { root, svc, store } = open({ sheet: 'settings' }, fakeSvc({ session: vi.fn(async () => 'c@x') }));
  root.querySelector<HTMLInputElement>('input[type="email"]')!.value = 'c@x';
  const pw = root.querySelector<HTMLInputElement>('input[type="password"]')!;
  pw.value = 'secret-pass';
  pw.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await vi.waitFor(() => expect(store.get().account).toEqual({ email: 'c@x' }));
  expect(svc.signIn).toHaveBeenCalledWith('c@x', 'secret-pass');
});

test('repeat taps on Sign in send one request, and the button is off while it is pending', async () => {
  let finish!: () => void;
  const signIn = vi.fn(() => new Promise<{ data: null }>((r) => { finish = () => r({ data: null }); }));
  const { root } = open({ sheet: 'settings' }, fakeSvc({ signIn: signIn as never }));
  root.querySelector<HTMLInputElement>('input[type="email"]')!.value = 'c@x';
  root.querySelector<HTMLInputElement>('input[type="password"]')!.value = 'secret-pass';
  const b = btn(root, 'Sign in');
  b.click(); b.click();
  root.querySelector<HTMLInputElement>('input[type="password"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(signIn).toHaveBeenCalledTimes(1);
  expect(b.disabled).toBe(true);
  finish();
  await vi.waitFor(() => expect(b.disabled).toBe(false));
});

// KL-065: places searched for while signed in do not stay on the phone after signing out.
test('signing out forgets the recent search spots', async () => {
  localStorage.setItem('klidar.recent', JSON.stringify([{ label: 'Spiro', lat: 35.31, lng: -94.57 }]));
  const { root } = open({ sheet: 'settings', account: { email: 'c@x' } });
  btn(root, 'Sign out').click();
  await flush();
  expect(localStorage.getItem('klidar.recent')).toBeNull();
});

test('Clear cache forgets recent search spots and says that offline areas are kept', async () => {
  localStorage.setItem('klidar.recent', JSON.stringify([{ label: 'Spiro', lat: 35.31, lng: -94.57 }]));
  const { root } = open({ sheet: 'settings' });
  expect(root.textContent).toMatch(/Offline areas are kept/);
  btn(root, 'Clear cache').click();
  await vi.waitFor(() => expect(localStorage.getItem('klidar.recent')).toBeNull());
});

// KL-067
test.each([
  ['Invalid login credentials', /Email or password is not right/],
  ['Request rate limit reached', /Too many tries/],
  ['Email not confirmed', /not been confirmed/],
  ['Database error granting user', /Could not sign in/],
])('a sign-in refused with "%s" is explained in plain words', async (error, said) => {
  const seen = toasts();
  const { root } = open({ sheet: 'settings' }, fakeSvc({ signIn: vi.fn(async () => ({ error })) }));
  root.querySelector<HTMLInputElement>('input[type="email"]')!.value = 'c@x';
  root.querySelector<HTMLInputElement>('input[type="password"]')!.value = 'secret-pass';
  btn(root, 'Sign in').click();
  await flush();
  expect(seen.join(' ')).toMatch(said);
});

const MOUND: KnownSite = { id: 'm1', name: 'Mound A', kind: 'burial', lat: 1.5, lng: 2.5, precision_m: 15, size_m: 200, is_test: true };
const signedIn = { email: 'c@x' };

test('a saved exact site opens in 3D with a box sized to it', () => {
  const { root, store } = open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND } });
  btn(root, '3D').click();
  expect(store.get().page).toEqual({ name: 'points', lat: 1.5, lng: 2.5, label: 'Mound A', sizeM: 320 });
  expect(store.get().sheet).toBe('none');
});

test('a saved site with no size opens in 3D at the usual 150 m box', () => {
  const { root, store } = open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND, size_m: null } });
  btn(root, '3D').click();
  expect(store.get().page).toMatchObject({ name: 'points', sizeM: 150 });
});

test('a town-level site and an unsaved site have no 3D button', () => {
  expect(btn(open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND, precision_m: 5000 } }).root, '3D')).toBeUndefined();
  expect(btn(open({ sheet: 'site', account: signedIn, siteDraft: { lat: 1.5, lng: 2.5 } }).root, '3D')).toBeUndefined();
});

test('the signed-out sheet has no 3D button and no engine line', () => {
  const { root } = open({ sheet: 'site', siteDraft: { ...MOUND, engine_version: '0.8.1', engine_score: 67 } });
  expect(btn(root, '3D')).toBeUndefined();
  expect(root.textContent).not.toContain('Engine');
});

test('the sheet shows what the engine made of the site, from the version stored with the result', () => {
  const found = open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND, engine_version: '0.8.1', engine_score: 67 } }).root;
  expect(found.textContent).toContain('Engine 0.8.1 · found · score 67');
  const missed = open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND, engine_version: '0.8.1', engine_score: null } }).root;
  expect(missed.textContent).toContain('Engine 0.8.1 · missed');
  const none = open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND } }).root;
  expect(none.textContent).not.toContain('Engine');
});

test('the sheet shows town, state and size under the coordinates', () => {
  const { root } = open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND, town: 'T', state: 'OK', size_m: 33.6 } });
  expect(root.textContent).toContain('T, OK · 34 m across');
});

test('a mound row with a suffixed ext_id links to its park profile; other ids do not', () => {
  const { root, store } = open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND, ext_id: 'US-001:craig' } });
  btn(root, 'View profile').click();
  expect(store.get().page).toEqual({ name: 'site', slug: 'us-001' });
  expect(btn(open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND, ext_id: 'K-7' } }).root, 'View profile')).toBeUndefined();
});

test('the sheet buttons run 3D, View profile, Save, Delete', () => {
  const { root } = open({ sheet: 'site', account: signedIn, siteDraft: { ...MOUND, ext_id: 'US-001:craig' } });
  const row = [...root.querySelectorAll<HTMLButtonElement>('.acct-row button')].map((b) => b.textContent);
  expect(row).toEqual(['3D', 'View profile', 'Save', 'Delete']);
});
