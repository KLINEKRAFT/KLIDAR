import { mountCandidateSheet, appleMapsUrl } from '../../src/ui/candidateSheet';
import { reticleElement } from '../../src/map/reticles';
import { createStore, initialState, type AppState, type Candidate } from '../../src/state/store';
import type { Detail } from '../../src/scan/detail';
import { fakeFinds } from '../notebook/fakeFinds';
import { CANDS } from './fakeCandidates';

const C: Candidate = { ...CANDS[0], components: { persistence: 1, match: 0.8, roundness: 0.9, height: 1, penalties: [{ label: 'Tree throw', weight: 0.1 }] } };
const DETAIL: Detail = {
  size: 4, longM: 30, shortM: 22,
  tiles: ['NW', 'NE', 'SE', 'SW'].map((label, i) => ({ label, azimuth: [315, 45, 135, 225][i], size: 4, pixels: new Uint8ClampedArray(16).fill(128) })),
  long: { d: [-10, 0, 10], z: [100, 101.6, 100] },
  short: { d: [-8, 0, 8], z: [100, 101.6, 100.1] },
};
const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;

function setup(detail = vi.fn(async () => DETAIL as Detail | null), over: Partial<AppState> = {}) {
  const store = createStore<AppState>({ ...initialState(), account: { email: 'c@x' }, candidates: [C, CANDS[1]], candidateId: 'C-01', sheet: 'candidate', ...over });
  const root = document.createElement('div');
  const svc = fakeFinds();
  const dismissed: Candidate[] = [];
  const opened: string[] = [];
  mountCandidateSheet(root, store, { svc, detail, onDismiss: (c) => dismissed.push(c), openUrl: (u) => opened.push(u) });
  return { store, root, svc, detail, dismissed, opened };
}

test('shows the id, score, measurements, no banner and could-also-be line', () => {
  const { root } = setup();
  expect(root.querySelector('h2')!.textContent).toContain('C-01');
  const t = root.textContent!;
  expect(t).toContain('82');
  expect(t).toContain('26 m across');
  expect(t).toContain('rise 1.6 m');
  expect(t).not.toMatch(/not a confirmed site/i);
  expect(t).toContain('No common look-alike found.');
});

test('asks the worker for the detail and draws four sun tiles and two cross-sections', async () => {
  const { root, detail } = setup();
  expect(detail).toHaveBeenCalledWith(C);
  await vi.waitFor(() => expect(root.querySelectorAll('.sun-tile')).toHaveLength(4));
  expect([...root.querySelectorAll('.sun-tile .cap')].map((n) => n.textContent)).toEqual(['NW', 'NE', 'SE', 'SW']);
  const svgs = root.querySelectorAll('svg.xsec');
  expect(svgs).toHaveLength(2);
  expect(svgs[0].querySelector('path')!.getAttribute('d')).toMatch(/^M/);
  expect(root.querySelector('.xsec-wrap')!.textContent).toContain('1.6 m');
  expect(root.textContent).toContain('30 m long');
});

test('when the scan grid is gone, says so instead of the tiles', async () => {
  const { root } = setup(vi.fn(async () => null));
  await vi.waitFor(() => expect(root.textContent).toContain('Scan again to see the sun-angle views'));
});

test('a ring ditch gets its own evidence bar when the scan found one', () => {
  const store = createStore<AppState>({ ...initialState(), candidates: [{ ...C, components: { ...C.components!, ditch: 0.75 } }], candidateId: 'C-01', sheet: 'candidate' });
  const root = document.createElement('div');
  mountCandidateSheet(root, store, { svc: fakeFinds(), detail: vi.fn(async () => DETAIL) });
  const labels = [...root.querySelectorAll('.ev-row')].map((r) => r.querySelector('.ev-label')!.textContent);
  expect(labels).toEqual(['Seen across scales', 'Dome match', 'Roundness', 'Height in range', 'Ring ditch', 'Tree throw']);
});

test('a large rise shows its own bars, not the small-rise ones', () => {
  const large = { persistence: 0, match: 0, roundness: 0, height: 0, penalties: [], large: { steep: 1, tall: 0.5, compact: 1, match: 0.7, platform: 0.4 } };
  const store = createStore<AppState>({ ...initialState(), candidates: [{ ...C, components: large }], candidateId: 'C-01', sheet: 'candidate' });
  const root = document.createElement('div');
  mountCandidateSheet(root, store, { svc: fakeFinds(), detail: vi.fn(async () => DETAIL) });
  const labels = [...root.querySelectorAll('.ev-row')].map((r) => r.querySelector('.ev-label')!.textContent);
  expect(labels).toEqual(['Steep sides', 'Height', 'Compact', 'Dome match', 'Platform shape']);
});

test('evidence bars show each score component and penalties', () => {
  const { root } = setup();
  const rows = [...root.querySelectorAll('.ev-row')];
  expect(rows.map((r) => r.querySelector('.ev-label')!.textContent)).toEqual(['Seen across scales', 'Dome match', 'Roundness', 'Height in range', 'Tree throw']);
  expect((rows[1].querySelector('.ev-bar i') as HTMLElement).style.width).toBe('80%');
  expect(rows[4].classList.contains('neg')).toBe(true);
});

test('Save saves the candidate as a find', async () => {
  const { root, svc } = setup();
  btn(root, 'Save').click();
  await vi.waitFor(() => expect(svc.save).toHaveBeenCalled());
});

test('Maps opens Apple Maps only on tap', () => {
  const { root, opened } = setup();
  expect(opened).toEqual([]);
  btn(root, 'Maps').click();
  expect(opened).toEqual([appleMapsUrl(C.lat, C.lng)]);
  expect(appleMapsUrl(35.31, -94.57)).toBe('https://maps.apple.com/?ll=35.310000,-94.570000&z=17');
});

test('Dismiss hides the candidate, remembers it and closes the sheet', () => {
  const { root, store, dismissed } = setup();
  btn(root, 'Dismiss').click();
  expect(dismissed.map((c) => c.id)).toEqual(['C-01']);
  expect(store.get().candidates.map((c) => c.id)).toEqual(['C-02']);
  expect(store.get().sheet).toBe('none');
});

test('3D opens the point-cloud view at the candidate', () => {
  const { root, store } = setup();
  btn(root, '3D').click();
  expect(store.get().page).toEqual({ name: 'points', lat: C.lat, lng: C.lng, label: `${C.id} · ${C.title}` });
  expect(store.get().sheet).toBe('none');
});

test('tapping a reticle opens the detail sheet for that candidate', () => {
  const store = createStore<AppState>({ ...initialState(), candidates: [C] });
  const node = reticleElement(C, store, 0);
  node.click();
  expect(store.get()).toMatchObject({ sheet: 'candidate', candidateId: 'C-01' });
});

test('soil is looked up only when asked, then shown as one line', async () => {
  const store = createStore<AppState>({ ...initialState(), candidates: [C], candidateId: 'C-01', sheet: 'candidate' });
  const root = document.createElement('div');
  const soil = vi.fn(async () => ({ data: { name: 'Kamie silt loam', drainage: 'Well drained', order: 'Alfisols' } }));
  mountCandidateSheet(root, store, { svc: fakeFinds(), detail: vi.fn(async () => null), soil });
  expect(soil).not.toHaveBeenCalled();
  btn(root, 'Look up soil').click();
  await vi.waitFor(() => expect(root.textContent).toContain('Kamie silt loam · Well drained · Alfisols'));
  expect(soil).toHaveBeenCalledWith(C.lat, C.lng);
});
