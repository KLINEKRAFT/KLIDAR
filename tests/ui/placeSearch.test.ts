import { mountSearchBar } from '../../src/ui/searchBar';
import { loadRecent } from '../../src/ui/recent';
import { createStore, initialState } from '../../src/state/store';
import type { Place } from '../../src/geo/places';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const P = (p: Partial<Place>): Place => ({ label: 'Spiro, OK', kind: 'Town', lat: 35.24, lng: -94.62, bounds: [-94.66, 35.23, -94.59, 35.25], ...p });

function setup(places: Place[] | { error: string }) {
  const root = document.createElement('div');
  const go: unknown[] = [];
  const s = mem();
  const search = vi.fn(async () => (Array.isArray(places) ? { data: places } : places));
  mountSearchBar(root, createStore(initialState()), (p) => go.push(p), { places: search as never, storage: s });
  const input = root.querySelector('input')!;
  const enter = (v: string) => { input.value = v; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); };
  return { root, go, s, search, enter, input };
}

test('the search bar says it takes places now', () => {
  const { input } = setup([]);
  expect(input.placeholder).toBe('Place, ZIP, coordinates or section');
});

test('a single match goes straight there, fitting its area, and is remembered', async () => {
  const { enter, go, s, search } = setup([P({})]);
  enter('Spiro, OK');
  await vi.waitFor(() => expect(go).toHaveLength(1));
  expect(search).toHaveBeenCalledWith('Spiro, OK');
  expect(go[0]).toEqual({ lat: 35.24, lng: -94.62, bounds: [-94.66, 35.23, -94.59, 35.25] });
  expect(loadRecent(s)[0]).toMatchObject({ label: 'Spiro, OK' });
});

test('several matches are listed to pick from', async () => {
  const { enter, go, root } = setup([P({}), P({ label: 'Spiro, AR', lat: 36, lng: -93 }), P({ label: 'Spiro Mounds Archaeological Center', kind: 'Landmark' })]);
  enter('Spiro');
  await vi.waitFor(() => expect(root.querySelectorAll('.recent button')).toHaveLength(3));
  expect(root.textContent).toContain('Places');
  const ar = [...root.querySelectorAll<HTMLButtonElement>('.recent button')].find((b) => b.textContent?.includes('Spiro, AR'))!;
  ar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  expect(go[0]).toMatchObject({ lat: 36, lng: -93 });
});

test('no match and no connection each say so', async () => {
  const a = setup([]);
  a.enter('Qwxyz');
  await vi.waitFor(() => expect(a.root.textContent).toContain('No place found'));
  const b = setup({ error: 'offline' });
  b.enter('Spiro');
  await vi.waitFor(() => expect(b.root.textContent).toContain("Can't reach place search"));
});

test('coordinates are never sent to the place search', () => {
  const { enter, search, go } = setup([P({})]);
  enter('35.31, -94.57');
  expect(search).not.toHaveBeenCalled();
  expect(go).toEqual([{ lat: 35.31, lng: -94.57 }]);
});

test.each(['999,999', '120, 500', '35.31, 94.57', '0 0'])('coordinates that are not in North America (%s) say so and are not sent to the place search', async (text) => {
  const { enter, search, go, root } = setup([P({})]);
  enter(text);
  await Promise.resolve();
  expect(root.textContent).toMatch(/outside North America/);
  expect(search).not.toHaveBeenCalled();
  expect(go).toEqual([]);
});

test('numbers that are not a coordinate pair still go to the place search', async () => {
  const { enter, search } = setup([P({})]);
  enter('74104');
  await vi.waitFor(() => expect(search).toHaveBeenCalledWith('74104'));
  enter('74104-1234');
  await vi.waitFor(() => expect(search).toHaveBeenCalledWith('74104-1234'));
});

// KL-058: Tab from the search field reaches the list of matches; the list closes when focus leaves both.
test('the list of matches stays open while focus moves into it, and closes when focus leaves', async () => {
  const { root, enter, input, go } = setup([P({ label: 'Springfield, MO' }), P({ label: 'Springfield, IL' })]);
  document.body.append(root);
  input.focus();
  enter('Springfield');
  const list = root.querySelector<HTMLElement>('.recent')!;
  await vi.waitFor(() => expect(list.hidden).toBe(false));
  const rows = [...list.querySelectorAll<HTMLElement>('button')];
  input.dispatchEvent(new FocusEvent('blur', { relatedTarget: rows[0] }));
  expect(list.hidden).toBe(false);
  rows[0].focus();
  rows[0].dispatchEvent(new FocusEvent('focusout', { relatedTarget: rows[1], bubbles: true }));
  expect(list.hidden).toBe(false);
  rows[1].dispatchEvent(new MouseEvent('click', { detail: 0, bubbles: true }));
  expect(go).toHaveLength(1);
  enter('Springfield');
  await vi.waitFor(() => expect(list.hidden).toBe(false));
  list.querySelector('button')!.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body, bubbles: true }));
  expect(list.hidden).toBe(true);
  root.remove();
});

// KL-071
test('a recent spot that was typed as coordinates shows them once, not twice', async () => {
  const { root, enter, input } = setup([]);
  enter('35.3120, -94.5690');
  input.value = '';
  input.dispatchEvent(new Event('focus'));
  const row = root.querySelector<HTMLButtonElement>('.recent button')!;
  expect(row.textContent!.match(/35\.3120/g)).toHaveLength(1);
});
