import { mountRail } from '../../src/ui/rail';
import { mountFieldSheet } from '../../src/field/fieldSheet';
import { mountFindSheet } from '../../src/notebook/findSheet';
import { accuracyRing, positionMarker } from '../../src/field/positionLayer';
import { fitSize } from '../../src/field/photo';
import { FIELD_NOTICE_KEY } from '../../src/field/gps';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { fakeFinds, mkFind } from '../notebook/fakeFinds';

beforeEach(() => localStorage.clear());
const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;

test('My location shows the field notice the first time, then turns location on and off', async () => {
  const store = createStore<AppState>(initialState());
  const root = document.createElement('div');
  mountRail(root, store);
  const loc = root.querySelector<HTMLButtonElement>('[aria-label="My location"]')!;
  loc.click();
  expect(store.get().sheet).toBe('field');
  expect(store.get().gps.on).toBe(false);
  localStorage.setItem(FIELD_NOTICE_KEY, '1');
  loc.click();
  await vi.waitFor(() => expect(store.get().gps.on).toBe(true));
  expect(loc.getAttribute('aria-pressed')).toBe('true');
  loc.click();
  expect(store.get().gps).toMatchObject({ on: false, fix: null });
});

test('the field notice covers permission, no digging, the law and privacy, and turns location on', async () => {
  const store = createStore<AppState>({ ...initialState(), sheet: 'field' });
  const root = document.createElement('div');
  mountFieldSheet(root, store);
  const t = root.textContent!;
  expect(t).toMatch(/permission/i);
  expect(t).toMatch(/dig/i);
  expect(t).toContain('(405) 325-7211');
  expect(t).toMatch(/stays on this phone/i);
  expect(t).toMatch(/not a confirmed site|possibilit/i);
  btn(root, 'Turn on location').click();
  await vi.waitFor(() => expect(store.get().gps.on).toBe(true));
  expect(store.get().sheet).toBe('none');
  expect(localStorage.getItem(FIELD_NOTICE_KEY)).toBe('1');
});

test('the position marker turns with the compass and the ring matches the accuracy', () => {
  const m = positionMarker();
  m.update(null);
  expect(m.node.classList.contains('no-heading')).toBe(true);
  m.update(90);
  expect(m.node.style.getPropertyValue('--heading')).toBe('90deg');
  const ring = accuracyRing({ lat: 35, lng: -95, accuracy: 50 });
  const lats = (ring.features[0].geometry as { coordinates: number[][][] }).coordinates[0].map((c) => c[1]);
  expect((Math.max(...lats) - 35) * 111195).toBeCloseTo(50, 0);
});

test('photos are scaled to fit 2048 px on the long side', () => {
  expect(fitSize(4032, 3024, 2048)).toEqual({ width: 2048, height: 1536 });
  expect(fitSize(1000, 800, 2048)).toEqual({ width: 1000, height: 800 });
  expect(fitSize(3024, 4032, 2048)).toEqual({ width: 1536, height: 2048 });
});

const F = mkFind({ id: 'f', seq: 3, lat: 35.01, lng: -95 });
function findSheet(svc = fakeFinds({}, [F]), resize = vi.fn(async () => ({ blob: new Blob(['x'], { type: 'image/jpeg' }), width: 2048, height: 1536 }))) {
  const store = createStore<AppState>({ ...initialState(), account: { email: 'c@x' }, finds: [F], findId: 'f', sheet: 'find', units: 'ft' } as AppState);
  const root = document.createElement('div');
  mountFindSheet(root, store, svc, { resize });
  return { store, root, svc, resize };
}

test('the find sheet gives straight-line distance and direction when location is on', () => {
  const { store, root } = findSheet();
  expect(root.textContent).toMatch(/Turn on My location/);
  store.set({ gps: { on: true, status: 'ok', fix: { lat: 35, lng: -95, accuracy: 6 }, heading: 0 } });
  const row = root.querySelector('.direction')!;
  expect(row.textContent).toContain('N');
  expect(row.textContent).toMatch(/0\.69 mi|3,6\d\d ft/);
  expect(row.textContent).toMatch(/straight line/i);
  expect(root.querySelector<HTMLElement>('.dir-arrow')!.style.transform).toBe('rotate(0deg)');
  store.set({ gps: { ...store.get().gps, heading: 90 } });
  expect(root.querySelector<HTMLElement>('.dir-arrow')!.style.transform).toBe('rotate(-90deg)');
});

test('Add photo resizes the picture and saves it to the find as a private photo', async () => {
  const { root, svc, resize } = findSheet();
  const input = root.querySelector<HTMLInputElement>('input[type=file]')!;
  expect(input.getAttribute('accept')).toBe('image/*');
  expect(input.getAttribute('capture')).toBe('environment');
  const file = new File(['raw'], 'IMG_1.HEIC', { type: 'image/heic' });
  Object.defineProperty(input, 'files', { value: [file] });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(svc.addSnapshot).toHaveBeenCalled());
  expect(resize).toHaveBeenCalledWith(file);
  expect(svc.addSnapshot).toHaveBeenCalledWith('f', expect.any(Blob), expect.objectContaining({ view: 'photo', width: 2048, height: 1536 }));
});

test('Profile on a find opens an east-west line through it', () => {
  const { store, root } = findSheet();
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Profile')!.click();
  const p = store.get().profile!;
  expect(store.get().sheet).toBe('profile');
  expect(p.a![1]).toBeCloseTo(35.01, 6);
  expect(p.b![1]).toBeCloseTo(35.01, 6);
  expect(p.a![0]).toBeLessThan(-95);
  expect(p.b![0]).toBeGreaterThan(-95);
});
