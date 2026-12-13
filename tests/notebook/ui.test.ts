import { mountFindSheet } from '../../src/notebook/findSheet';
import { mountNotebookPage } from '../../src/notebook/notebookPage';
import { findMarker } from '../../src/notebook/findsLayer';
import { mountLayersSheet } from '../../src/ui/layersSheet';
import { mountSettings } from '../../src/ui/settings';
import { parseRoute } from '../../src/sites/router';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { fakeFinds, mkFind } from './fakeFinds';

const A = mkFind({ id: 'a', seq: 1, score: 60, status: 'new', last_seen: '2026-12-01T00:00:00Z' });
const B = mkFind({ id: 'b', seq: 2, score: 90, status: 'promising', confidence: 4, last_seen: '2026-12-10T00:00:00Z', last_scan_missing: true });
const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;

function sheet(over: Partial<AppState> = {}, svc = fakeFinds({ sightings: vi.fn(async () => ({ data: [
  { id: 's1', find_id: 'b', seen_at: '2026-12-01T00:00:00Z', score: 85, height_m: 1, diameter_m: 20, engine_version: '0.2.0' },
  { id: 's2', find_id: 'b', seen_at: '2026-12-10T00:00:00Z', score: 90, height_m: 1, diameter_m: 20, engine_version: '0.2.0' },
] })) }, [A, B])) {
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [A, B], findId: 'b', sheet: 'find' as const, ...over });
  const root = document.createElement('div');
  mountFindSheet(root, store, svc);
  return { store, root, svc };
}

test('the find sheet shows the number, score history and the missing flag', async () => {
  const { root } = sheet();
  expect(root.querySelector('h2')!.textContent).toBe('N-02');
  await vi.waitFor(() => expect(root.textContent).toContain('85 → 90'));
  expect(root.textContent).toContain('Not found in latest scan');
});

test('status and confidence changes are saved', async () => {
  const { root, svc } = sheet();
  btn(root, 'Ruled out').click();
  expect(svc.update).toHaveBeenCalledWith('b', { status: 'ruled_out' });
  btn(root, '2').click();
  expect(svc.update).toHaveBeenCalledWith('b', { confidence: 2 });
});

test('notes save when the field loses focus', () => {
  const { root, svc } = sheet();
  const t = root.querySelector<HTMLTextAreaElement>('textarea')!;
  t.value = 'Round, faint ditch on the north side';
  t.dispatchEvent(new Event('blur'));
  expect(svc.update).toHaveBeenCalledWith('b', { notes: 'Round, faint ditch on the north side' });
});

test('Delete asks once, then removes the find', async () => {
  const { root, svc, store } = sheet();
  btn(root, 'Delete').click();
  expect(svc.remove).not.toHaveBeenCalled();
  btn(root, 'Delete find and snapshots').click();
  await vi.waitFor(() => expect(svc.remove).toHaveBeenCalledWith('b'));
  await vi.waitFor(() => expect(store.get().sheet).toBe('none'));
});

test('Snapshot and Fly to hand off to the map', () => {
  const { root } = sheet();
  const heard: string[] = [];
  window.addEventListener('klidar:snapshot', (e) => heard.push(`snap:${(e as CustomEvent).detail}`));
  window.addEventListener('klidar:flyto', () => heard.push('fly'));
  btn(root, 'Snapshot').click();
  btn(root, 'Fly to').click();
  expect(heard).toEqual(['snap:b', 'fly']);
});

test('snapshots show as a strip of thumbnails', async () => {
  const svc = fakeFinds({ snapshots: vi.fn(async () => ({ data: [{ id: 's', find_id: 'b', path: 'p', view: 'SLOPE', width: 10, height: 20, caption: null, taken_at: '2026-12-11T00:00:00Z', url: 'https://signed/p' }] })) }, [A, B]);
  const { root } = sheet({}, svc);
  await vi.waitFor(() => expect(root.querySelector<HTMLImageElement>('.snap-strip img')?.getAttribute('src')).toBe('https://signed/p'));
});

function page(over: Partial<AppState> = {}) {
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [A, B], page: { name: 'notebook' as const }, ...over });
  const root = document.createElement('div');
  mountNotebookPage(root, store);
  return { store, root };
}

test('the notebook lists finds by score, filters by status and flags missing ones', () => {
  const { root } = page();
  const rows = () => [...root.querySelectorAll('.find-row')].map((r) => r.querySelector('.find-num')!.textContent);
  expect(rows()).toEqual(['N-02', 'N-01']);
  expect(root.querySelectorAll('.find-row')[0].textContent).toContain('Not found in latest scan');
  btn(root, 'Newest').click();
  expect(rows()).toEqual(['N-02', 'N-01']);
  const sel = root.querySelector<HTMLSelectElement>('select[name="status"]')!;
  sel.value = 'new'; sel.dispatchEvent(new Event('change'));
  expect(rows()).toEqual(['N-01']);
});

test('tapping a row opens the find', () => {
  const { root, store } = page();
  root.querySelector<HTMLElement>('.find-row')!.click();
  expect(store.get()).toMatchObject({ findId: 'b', sheet: 'find' });
});

test('an empty notebook explains how to start', () => {
  const { root } = page({ finds: [] });
  expect(root.textContent).toContain('No saved finds yet. Scan, then tap Save on a candidate.');
});

test('signed out, the notebook asks to sign in', () => {
  const { root } = page({ account: null, finds: [] });
  expect(root.textContent).toContain('Sign in from Settings');
});

test('#/notebook routes to the notebook', () => {
  expect(parseRoute('#/notebook')).toEqual({ name: 'notebook' });
});

test('Settings opens the notebook; Layers toggles saved finds', () => {
  const store = createStore({ ...initialState(), sheet: 'settings' as AppState['sheet'] });
  const root = document.createElement('div');
  mountSettings(root, store);
  mountLayersSheet(root, store);
  btn(root, 'Notebook').click();
  expect(store.get().page).toEqual({ name: 'notebook' });
  store.set({ sheet: 'layers' });
  const row = [...root.querySelectorAll('.scale-row')].find((r) => r.textContent?.includes('Saved finds'))!;
  [...row.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Hide')!.click();
  expect(store.get().showFinds).toBe(false);
});

test('find markers carry the find number', () => {
  const m = findMarker(B);
  expect(m.textContent).toContain('N-02');
  expect(m.getAttribute('aria-label')).toBe('Saved find N-02, score 90');
});

const pressed = (root: ParentNode, text: string) => btn(root, text).getAttribute('aria-pressed');

test('a status change that cannot be saved goes back to what it was', async () => {
  const { root, store } = sheet({}, fakeFinds({ update: vi.fn(async () => ({ error: 'offline' as const })) }, [A, B]));
  btn(root, 'Ruled out').click();
  await vi.waitFor(() => expect(pressed(root, 'Promising')).toBe('true'));
  expect(pressed(root, 'Ruled out')).toBe('false');
  expect(store.get().finds.find((f) => f.id === 'b')!.status).toBe('promising');
});

test('a confidence change that cannot be saved goes back to what it was', async () => {
  const { root, store } = sheet({}, fakeFinds({ update: vi.fn(async () => ({ error: 'offline' as const })) }, [A, B]));
  btn(root, '2').click();
  await vi.waitFor(() => expect(pressed(root, '4')).toBe('true'));
  expect(pressed(root, '2')).toBe('false');
  expect(store.get().finds.find((f) => f.id === 'b')!.confidence).toBe(4);
});

test('notes typed just before the sheet closes are still saved', async () => {
  const { root, store, svc } = sheet();
  const notes = root.querySelector<HTMLTextAreaElement>('textarea')!;
  notes.value = 'Low rise beside the creek';
  store.set({ sheet: 'none' });
  await vi.waitFor(() => expect(svc.update).toHaveBeenCalledWith('b', { notes: 'Low rise beside the creek' }));
  expect(svc.update).toHaveBeenCalledTimes(1);
});

test('a second tap on the delete confirmation does not send a second delete', async () => {
  let finish!: () => void;
  const remove = vi.fn(() => new Promise<{ data: null }>((r) => { finish = () => r({ data: null }); }));
  const { root, store } = sheet({}, fakeFinds({ remove: remove as never }, [A, B]));
  btn(root, 'Delete').click();
  const yes = btn(root, 'Delete find and snapshots');
  yes.click();
  yes.click();
  expect(remove).toHaveBeenCalledTimes(1);
  expect(yes.disabled).toBe(true);
  finish();
  await vi.waitFor(() => expect(store.get().sheet).toBe('none'));
});

// KL-032: the finds list was serialised on every state change, including each compass tick.
test('the notebook does no work for state changes while another page is showing', () => {
  const { store } = page({ page: { name: 'map' as const } });
  const spy = vi.spyOn(JSON, 'stringify');
  for (let i = 0; i < 5; i++) store.set({ gps: { ...store.get().gps, heading: i } });
  expect(spy).not.toHaveBeenCalled();
  spy.mockRestore();
});

test('an open notebook is not rebuilt by a change that is not about finds', () => {
  const { store, root } = page();
  const before = root.querySelector('.find-list');
  const spy = vi.spyOn(JSON, 'stringify');
  store.set({ gps: { ...store.get().gps, heading: 90 } });
  expect(spy).not.toHaveBeenCalled();
  expect(root.querySelector('.find-list')).toBe(before);
  spy.mockRestore();
});

// KL-062
test('the find sheet and the notebook both say a find is a possibility, not a confirmed site', () => {
  expect(sheet().root.textContent).toMatch(/possibility, not a confirmed site/i);
  expect(page().root.textContent).toMatch(/possibilit(y|ies), not (a )?confirmed sites?/i);
});

// KL-071
test('opening the Notebook moves focus to its heading, and a later change to the finds does not pull focus back', () => {
  const { root, store } = page({ page: { name: 'map' } });
  document.body.append(root);
  store.set({ page: { name: 'notebook' } });
  expect(document.activeElement?.tagName).toBe('H1');
  const sel = root.querySelector<HTMLSelectElement>('select[name="status"]')!;
  sel.focus();
  store.set({ finds: [A] });
  expect(document.activeElement?.tagName).not.toBe('H1');
  root.remove();
});
