import { mountDock } from '../../src/ui/dock';
import { mountToast } from '../../src/ui/toast';
import { CANDS } from './fakeCandidates';
import { layoutBoxes, type Box } from '../../src/ui/layout';
import { createStore, initialState } from '../../src/state/store';

const setup = (candidates = CANDS) => {
  const store = createStore({ ...initialState(), candidates });
  const root = document.createElement('div');
  mountDock(root, store);
  return { store, root };
};

test('collapsed bar summarises the candidates in view', () => {
  const { root } = setup();
  expect(root.textContent).toContain('3 candidates in view');
  expect(root.textContent).toContain('Top · C-01 · 82');
});

test('tapping the bar expands the dock', () => {
  const { store, root } = setup();
  root.querySelector<HTMLButtonElement>('.dock-bar')!.click();
  expect(store.get().dock.expanded).toBe(true);
  expect(root.querySelectorAll('.cand').length).toBe(3);
});

test('index is clamped to the last card', () => {
  const { store, root } = setup();
  store.set({ dock: { expanded: true, index: 9 } });
  const on = root.querySelectorAll('[data-pager].on');
  expect(on.length).toBe(1);
  expect(on[0].getAttribute('data-i')).toBe('2');
});

test('tapping a pager square selects that card', () => {
  const { store, root } = setup();
  store.set({ dock: { expanded: true, index: 0 } });
  root.querySelector<HTMLButtonElement>('[data-pager][data-i="1"]')!.click();
  expect(store.get().dock.index).toBe(1);
});

test('collapse button returns to the bar', () => {
  const { store, root } = setup();
  store.set({ dock: { expanded: true, index: 0 } });
  root.querySelector<HTMLButtonElement>('[aria-label="Collapse candidates"]')!.click();
  expect(store.get().dock.expanded).toBe(false);
});

test('cards show measurements, evidence and the look-alike', () => {
  const { store, root } = setup();
  store.set({ dock: { expanded: true, index: 0 } });
  const cards = root.querySelectorAll('.cand');
  expect(cards[0].textContent).toContain('26 m across · rise 1.6 m');
  expect(cards[0].textContent).toContain('No common look-alike found');
  expect(cards[1].textContent).toContain('Could also be: Terrace or berm');
  expect(cards[0].textContent).toContain('Rises 1.6 m');
});

test('a candidate on a known site is tagged Already recorded', () => {
  const { store, root } = setup();
  store.set({ dock: { expanded: true, index: 0 } });
  const cards = root.querySelectorAll('.cand');
  expect(cards[2].textContent).toContain('Already recorded');
  expect(cards[0].textContent).not.toContain('Already recorded');
});

test('empty candidates hides the dock but keeps the scan button', () => {
  const { root } = setup([]);
  expect(root.querySelector('.dock-bar')).toBeNull();
  expect(root.querySelector('.scan-btn')).not.toBeNull();
});

test('scan button asks for a scan', () => {
  const { root } = setup();
  const heard = vi.fn();
  window.addEventListener('klidar:scan', heard);
  root.querySelector<HTMLButtonElement>('.scan-btn')!.click();
  expect(heard).toHaveBeenCalledTimes(1);
  window.removeEventListener('klidar:scan', heard);
});

test('saving traces the card border', async () => {
  const { fakeFinds } = await import('../notebook/fakeFinds');
  const store = createStore({ ...initialState(), candidates: CANDS, account: { email: 'c@x' } });
  const root = document.createElement('div');
  mountDock(root, store, fakeFinds());
  store.set({ dock: { expanded: true, index: 0 } });
  const card = root.querySelector<HTMLElement>('.cand')!;
  [...card.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes('Save'))!.click();
  await vi.waitFor(() => expect(root.querySelector('.cand')!.textContent).toContain('Saved'));
});

test('dock panels use augmented-ui frames', () => {
  const { store, root } = setup();
  expect(root.querySelector('.dock-bar')!.getAttribute('data-augmented-ui')).toBe('tl-clip br-clip border');
  store.set({ dock: { expanded: true, index: 0 } });
  expect(root.querySelector('.cand')!.getAttribute('data-augmented-ui')).toBe('tl-clip br-clip border');
});

test('coords readout sits clear of chips, rail and status', () => {
  const b = layoutBoxes(375, 667, { safeTop: 20, safeBottom: 0, expanded: false });
  expect(b.coords.top).toBeGreaterThanOrEqual(b.chips.bottom);
  expect(b.status.top).toBeGreaterThanOrEqual(b.coords.bottom);
});

const overlaps = (a: Box, b: Box) => a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right;

test.each([
  [375, 667, 0, false],
  [375, 667, 0, true],
  [390, 844, 34, false],
  [390, 844, 34, true],
])('controls do not overlap at %ix%i (safe bottom %i, expanded %s)', (w, h, safe, expanded) => {
  const boxes = layoutBoxes(w, h, { safeTop: safe ? 47 : 20, safeBottom: safe, expanded });
  const names = Object.keys(boxes) as (keyof typeof boxes)[];
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++)
      expect(overlaps(boxes[names[i]], boxes[names[j]]), `${names[i]} vs ${names[j]}`).toBe(false);
  Object.values(boxes).forEach(b => { expect(b.top).toBeGreaterThanOrEqual(0); expect(b.bottom).toBeLessThanOrEqual(h); });
});

test('pager squares are full tap targets', () => {
  const { store, root } = setup();
  store.set({ dock: { expanded: true, index: 0 } });
  root.querySelectorAll<HTMLButtonElement>('[data-pager]').forEach(b => {
    expect(b.style.minWidth).toBe('44px');
    expect(b.style.minHeight).toBe('44px');
  });
});

test('3D on a card opens the point-cloud view at that candidate', () => {
  const { store, root } = setup();
  store.set({ dock: { expanded: true, index: 0 } });
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === '3D')!.click();
  const c = CANDS[0];
  expect(store.get().page).toEqual({ name: 'points', lat: c.lat, lng: c.lng, label: `${c.id} · ${c.title}` });
});

test('a new scan with the same number of candidates redraws the summary', () => {
  const { store, root } = setup();
  expect(root.textContent).toContain('Top · C-01 · 82');
  store.set({ candidates: CANDS.map((c) => (c.id === 'C-01' ? { ...c, score: 57 } : c)) });
  expect(root.textContent).toContain('Top · C-02 · 64');
});

test('a ridge card says long and crest, titles itself as a possibility, and has no look-alike line', () => {
  const ridge = { ...CANDS[0], id: 'C-09', title: 'Possible effigy or linear earthwork', alt: 'Possible effigy or linear earthwork', diameterM: 310, riseM: 0.5, evidence: ['Winding ridge about 310 m long and 3 m wide'] };
  const { store, root } = setup([ridge]);
  store.set({ dock: { expanded: true, index: 0 } });
  const card = root.querySelector('.cand')!.textContent!;
  expect(card).toContain('310 m long · crest 0.5 m');
  expect(card).toContain('Possible effigy or linear earthwork');
  expect(card).not.toContain('across');
  expect(card).not.toContain('Could also be');
});
