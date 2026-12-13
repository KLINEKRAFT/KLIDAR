import { mountDock } from '../../src/ui/dock';
import { mountToast } from '../../src/ui/toast';
import { afterScan } from '../../src/notebook/sync';
import { createStore, initialState } from '../../src/state/store';
import { CANDS } from '../ui/fakeCandidates';
import { fakeFinds, mkFind } from './fakeFinds';
import { windowForView } from '../../src/elevation/window';

const toasts = () => { const seen: string[] = []; window.addEventListener('klidar:toast', (e) => seen.push(String((e as CustomEvent).detail))); return seen; };
const saveBtn = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('.cand button')].find((b) => b.textContent?.includes('Save'))!;

function setup(svc = fakeFinds(), account: { email: string } | null = { email: 'c@x' }) {
  const store = createStore({ ...initialState(), candidates: CANDS, account, dock: { expanded: true, index: 0 } });
  const root = document.createElement('div');
  mountDock(root, store, svc);
  return { store, root, svc };
}

test('Save creates a find and the card then shows it as saved', async () => {
  const seen = toasts();
  const { root, store, svc } = setup();
  saveBtn(root).click();
  await vi.waitFor(() => expect(store.get().candidates[0].findNumber).toBe('N-01'));
  expect(svc.save).toHaveBeenCalledTimes(1);
  expect(root.querySelector('.cand')!.textContent).toContain('Saved · N-01');
  expect(seen).toContain('Saved as N-01');
  expect(store.get().finds.map((f) => f.id)).toEqual(['f1']);
});

test('a saved card opens its find instead of saving again', async () => {
  const { root, store, svc } = setup();
  store.set({ candidates: CANDS.map((c, i) => (i === 0 ? { ...c, findId: 'f9', findNumber: 'N-09' } : c)) });
  const b = [...root.querySelectorAll<HTMLButtonElement>('.cand button')].find((x) => x.textContent?.includes('Saved'))!;
  b.click();
  expect(svc.save).not.toHaveBeenCalled();
  expect(store.get()).toMatchObject({ findId: 'f9', sheet: 'find' });
});

test('signed out: Save explains and does nothing', async () => {
  const seen = toasts();
  const { root, svc } = setup(fakeFinds(), null);
  saveBtn(root).click();
  await vi.waitFor(() => expect(seen).toContain('Sign in from Settings to save finds'));
  expect(svc.save).not.toHaveBeenCalled();
});

test('after a scan: matched candidates are tagged, sightings recorded, unmatched finds in view marked missing', async () => {
  const onC1 = mkFind({ id: 'a', seq: 3, lat: CANDS[0].lat, lng: CANDS[0].lng });
  const lost = mkFind({ id: 'b', seq: 4, lat: CANDS[0].lat + 0.002, lng: CANDS[0].lng });
  const svc = fakeFinds({}, [onC1, lost]);
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [onC1, lost] });
  const out = await afterScan(store, svc, CANDS, windowForView([-94.6, 35.29, -94.55, 35.33]))
  await vi.waitFor(() => expect(svc.markMissing).toHaveBeenCalledTimes(2));
  expect(out[0]).toMatchObject({ findId: 'a', findNumber: 'N-03' });
  expect(out[1].findId).toBeUndefined();
  expect(svc.addSightings).toHaveBeenCalledWith([expect.objectContaining({ find_id: 'a', score: 82 })]);
  expect(svc.markMissing).toHaveBeenCalledWith(['b'], true);
  expect(svc.markMissing).toHaveBeenCalledWith(['a'], false);
});

test('a dismissed candidate on a saved find still counts as seen, and is left out of the results', async () => {
  const onC1 = mkFind({ id: 'a', seq: 3, lat: CANDS[0].lat, lng: CANDS[0].lng });
  const svc = fakeFinds({}, [onC1]);
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [onC1] });
  const hideFirst = (c: typeof CANDS) => c.filter((x) => x.id !== 'C-01');
  const out = await afterScan(store, svc, CANDS, windowForView([-94.6, 35.29, -94.55, 35.33]), hideFirst);
  await vi.waitFor(() => expect(svc.markMissing).toHaveBeenCalledTimes(2));
  expect(out.map((c) => c.id)).toEqual(['C-02', 'C-03']);
  expect(svc.markMissing).toHaveBeenCalledWith([], true);
  expect(svc.markMissing).toHaveBeenCalledWith(['a'], false);
});

test('the display filter also applies when there are no finds to match', async () => {
  const store = createStore({ ...initialState(), account: null });
  const out = await afterScan(store, fakeFinds(), CANDS, windowForView([-94.6, 35.29, -94.55, 35.33]), (c) => c.slice(1));
  expect(out.map((c) => c.id)).toEqual(['C-02', 'C-03']);
});

test('after a scan while signed out: candidates pass through untouched', async () => {
  const svc = fakeFinds();
  const store = createStore({ ...initialState(), account: null });
  expect(await afterScan(store, svc, CANDS, windowForView([-95, 35, -94, 36]))).toEqual(CANDS);
  expect(svc.addSightings).not.toHaveBeenCalled();
});

test('after a scan: a hung notebook server does not hold back the results', async () => {
  const onC1 = mkFind({ id: 'a', lat: CANDS[0].lat, lng: CANDS[0].lng });
  const svc = fakeFinds({ addSightings: vi.fn(() => new Promise<never>(() => {})) }, [onC1]);
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [onC1] });
  const out = await Promise.race([afterScan(store, svc, CANDS, windowForView([-94.6, 35.29, -94.55, 35.33])), new Promise((r) => setTimeout(() => r('hung'), 200))]);
  expect(out).not.toBe('hung');
  expect((out as typeof CANDS)[0]).toMatchObject({ findId: 'a' });
});

test('after a scan: a failed write stops the rest of the writes', async () => {
  const onC1 = mkFind({ id: 'a', lat: CANDS[0].lat, lng: CANDS[0].lng });
  const svc = fakeFinds({ addSightings: vi.fn(async () => ({ error: 'offline' })) }, [onC1]);
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [onC1] });
  await afterScan(store, svc, CANDS, windowForView([-94.6, 35.29, -94.55, 35.33]));
  await vi.waitFor(() => expect(svc.addSightings).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 20));
  expect(svc.markMissing).not.toHaveBeenCalled();
});

test('a second tap while a save is in flight does not create a second find, even after the card re-renders', async () => {
  let release!: () => void;
  const svc = fakeFinds();
  const orig = svc.save;
  svc.save = vi.fn(async (c, e) => { await new Promise<void>((r) => (release = r)); return orig(c, e); });
  const { root, store } = setup(svc);
  saveBtn(root).click();
  store.set({ dock: { expanded: true, index: 1 } });
  store.set({ dock: { expanded: true, index: 0 } });
  saveBtn(root).click();
  release();
  await vi.waitFor(() => expect(store.get().candidates[0].findNumber).toBe('N-01'));
  expect(svc.save).toHaveBeenCalledTimes(1);
});

void mountToast;
