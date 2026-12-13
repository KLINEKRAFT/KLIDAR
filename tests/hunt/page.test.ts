import { mountHuntsPage } from '../../src/hunt/huntsPage';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { fakeHunts, mkHunt } from './fakeHunts';

const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const open = (over: Partial<AppState> = {}) => {
  const root = document.createElement('div');
  document.body.replaceChildren(root);
  const store = createStore<AppState>({ ...initialState(), account: { email: 'c@x' }, page: { name: 'hunts' }, ...over });
  return { root, store };
};

test('signed out, the page asks to sign in and loads nothing', async () => {
  const { root, store } = open({ account: null });
  const svc = fakeHunts();
  mountHuntsPage(root, store, svc);
  expect(root.textContent).toContain('Sign in from Settings');
  expect(svc.list).not.toHaveBeenCalled();
});

test('lists hunts with their progress; New hunt starts drawing on the map', async () => {
  const { root, store } = open();
  mountHuntsPage(root, store, fakeHunts());
  await vi.waitFor(() => expect(root.textContent).toContain('Le Flore east'));
  expect(root.textContent).toContain('212 of 640 tiles');
  expect(root.textContent).toMatch(/possible/i);
  btn(root, 'New hunt')!.click();
  expect(store.get().page).toEqual({ name: 'map' });
  expect(store.get().huntDraw).toEqual({ points: [] });
});

test('a hunt opens its ranked review queue, worded as possibilities, with the law line', async () => {
  const { root, store } = open();
  const svc = fakeHunts();
  mountHuntsPage(root, store, svc);
  await vi.waitFor(() => expect(root.querySelector('.hunt-row')).toBeTruthy());
  (root.querySelector('.hunt-row') as HTMLElement).click();
  expect(store.get().huntId).toBe('h1');
  await vi.waitFor(() => expect(root.querySelectorAll('.queue-row')).toHaveLength(2));
  expect(svc.candidates).toHaveBeenCalledWith('h1');
  const rows = root.querySelectorAll('.queue-row');
  expect(rows[0].textContent).toContain('H-01');
  expect(rows[0].textContent).toContain('81');
  expect(rows[0].querySelector('.unseen')).toBeTruthy();
  expect(rows[1].querySelector('.unseen')).toBeFalsy();
  expect(root.textContent).toMatch(/not confirmed sites/i);
  expect(root.textContent).toContain('(405) 325-7211');
  expect(root.textContent).toMatch(/never dig/i);
});

test('opening a queue row shows it on the map in the usual card, with the whole queue in the dock', async () => {
  const { root, store } = open({ huntId: 'h1' });
  const svc = fakeHunts();
  const flights: unknown[] = [];
  window.addEventListener('klidar:flyto', (e) => flights.push((e as CustomEvent).detail));
  mountHuntsPage(root, store, svc);
  await vi.waitFor(() => expect(root.querySelectorAll('.queue-row')).toHaveLength(2));
  (root.querySelectorAll('.queue-row')[1] as HTMLElement).click();
  const s = store.get();
  expect(s.page).toEqual({ name: 'map' });
  expect(s.candidates.map((c) => c.id)).toEqual(['H-01', 'H-02']);
  expect(s.candidateId).toBe('H-02');
  expect(s.sheet).toBe('candidate');
  expect(s.dock.index).toBe(1);
  expect(s.huntArea).toEqual(mkHunt().area.coordinates[0]);
  expect(flights.at(-1)).toMatchObject({ lat: 35.32, lng: -94.57 });
  expect(svc.markSeen).toHaveBeenCalledWith('hc2');
});

test('Scan now keeps asking the server for tiles until the queue is idle, then refreshes', async () => {
  const { root, store } = open({ huntId: 'h1' });
  let n = 0;
  const svc = fakeHunts({ work: vi.fn(async () => ({ data: { scanned: 2, idle: ++n >= 3 } })) });
  mountHuntsPage(root, store, svc);
  await vi.waitFor(() => expect(btn(root, 'Scan now')).toBeTruthy());
  btn(root, 'Scan now')!.click();
  await vi.waitFor(() => expect(svc.work).toHaveBeenCalledTimes(3));
  await vi.waitFor(() => expect(root.textContent).toContain('6 tiles scanned'));
  expect((svc.list as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1);
});

test('Scan now stops when the page closes', async () => {
  const { root, store } = open({ huntId: 'h1' });
  const svc = fakeHunts({ work: vi.fn(async () => { store.set({ page: { name: 'map' } }); return { data: { scanned: 1, idle: false } }; }) });
  mountHuntsPage(root, store, svc);
  await vi.waitFor(() => expect(btn(root, 'Scan now')).toBeTruthy());
  btn(root, 'Scan now')!.click();
  await new Promise((r) => setTimeout(r, 30));
  expect(svc.work).toHaveBeenCalledTimes(1);
});

test('Pause and Delete; delete asks twice', async () => {
  const { root, store } = open({ huntId: 'h1' });
  const svc = fakeHunts();
  mountHuntsPage(root, store, svc);
  await vi.waitFor(() => expect(btn(root, 'Pause')).toBeTruthy());
  btn(root, 'Pause')!.click();
  expect(svc.setPaused).toHaveBeenCalledWith('h1', true);
  btn(root, 'Delete')!.click();
  expect(svc.remove).not.toHaveBeenCalled();
  btn(root, 'Tap again to delete')!.click();
  await vi.waitFor(() => expect(svc.remove).toHaveBeenCalledWith('h1'));
  await vi.waitFor(() => expect(store.get().huntId).toBeNull());
});

test('opened straight at Hunts before the account is known, the list loads once the account arrives', async () => {
  const { root, store } = open({ account: null });
  const svc = fakeHunts();
  mountHuntsPage(root, store, svc);
  expect(svc.list).not.toHaveBeenCalled();
  store.set({ account: { email: 'c@x' } });
  await vi.waitFor(() => expect(root.textContent).toContain('Le Flore east'));
  expect(svc.list).toHaveBeenCalledTimes(1);
});

test('Stop then Scan now leaves one scan loop running, not two', async () => {
  const { root, store } = open({ huntId: 'h1' });
  const answers: ((idle: boolean) => void)[] = [];
  const svc = fakeHunts({ work: vi.fn(() => new Promise<{ data: { scanned: number; idle: boolean } }>((r) => { answers.push((idle) => r({ data: { scanned: 1, idle } })); })) });
  mountHuntsPage(root, store, svc);
  await vi.waitFor(() => expect(btn(root, 'Scan now')).toBeTruthy());
  btn(root, 'Scan now')!.click();
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  btn(root, 'Stop')!.click();
  btn(root, 'Scan now')!.click();
  await vi.waitFor(() => expect(answers).toHaveLength(2));
  // The first loop's request comes back after it was stopped: it must not carry on alongside the second.
  answers[0](false);
  await new Promise((r) => setTimeout(r, 30));
  expect(svc.work).toHaveBeenCalledTimes(2);
  answers[1](true);
  await vi.waitFor(() => expect(btn(root, 'Scan now')).toBeTruthy());
});

test('an armed Delete goes back to Delete after a few seconds', async () => {
  const { root, store } = open({ huntId: 'h1' });
  const svc = fakeHunts();
  mountHuntsPage(root, store, svc);
  await vi.waitFor(() => expect(btn(root, 'Delete')).toBeTruthy());
  vi.useFakeTimers();
  try {
    btn(root, 'Delete')!.click();
    expect(btn(root, 'Tap again to delete')).toBeTruthy();
    await vi.advanceTimersByTimeAsync(4100);
    expect(btn(root, 'Tap again to delete')).toBeUndefined();
    btn(root, 'Delete')!.click();
    expect(svc.remove).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

test('a queue result on a spot already saved opens as that find, so Save cannot add it twice', async () => {
  const { mkFind } = await import('../notebook/fakeFinds');
  const saved = mkFind({ id: 'a', seq: 3, lat: 35.31, lng: -94.57 });
  const { root, store } = open({ huntId: 'h1', finds: [saved] });
  mountHuntsPage(root, store, fakeHunts());
  await vi.waitFor(() => expect(root.querySelectorAll('.queue-row')).toHaveLength(2));
  (root.querySelectorAll('.queue-row')[0] as HTMLElement).click();
  const [first, second] = store.get().candidates;
  expect(first).toMatchObject({ findId: 'a', findNumber: 'N-03' });
  expect(second.findId).toBeUndefined();
});

// KL-071
test('opening the Hunts page moves focus to its heading', () => {
  const { root, store } = open({ page: { name: 'map' } });
  document.body.append(root);
  mountHuntsPage(root, store, fakeHunts());
  store.set({ page: { name: 'hunts' } });
  expect(document.activeElement?.tagName).toBe('H1');
  root.remove();
});
