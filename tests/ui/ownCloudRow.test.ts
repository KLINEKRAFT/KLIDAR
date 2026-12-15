import { ownCloudRow } from '../../src/ui/ownCloudRow';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { getOwnFile, setOwnFile } from '../../src/pointcloud/ownFile';
import { copcFile, polyfillBlobBytes } from '../pointcloud/fakeCopc';

beforeAll(polyfillBlobBytes);
afterEach(() => setOwnFile(null));

const setup = () => {
  const store = createStore<AppState>(initialState());
  const row = ownCloudRow(store);
  store.subscribe(row.update);
  row.update(store.get());
  document.body.append(row.node);
  return { store, row, node: row.node };
};
const btn = (n: HTMLElement, text: string) => [...n.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === text);
const pick = async (n: HTMLElement, file: File | null) => {
  const input = n.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: file ? [file] : [], configurable: true });
  input.dispatchEvent(new Event('change'));
  await vi.waitFor(() => expect(n.hasAttribute('aria-busy')).toBe(false));
};

test('shows Choose a file with no file, and no Fly or Remove', () => {
  const { node } = setup();
  expect(btn(node, 'Choose a file')).toBeTruthy();
  expect(btn(node, 'Fly to file')?.hasAttribute('hidden')).toBe(true);
  expect(btn(node, 'Remove')?.hasAttribute('hidden')).toBe(true);
  const input = node.querySelector<HTMLInputElement>('input[type="file"]')!;
  expect(input.accept).toBe('.laz');
  expect(input.hidden).toBe(true);
});

test('Choose a file opens the picker', () => {
  const { node } = setup();
  const input = node.querySelector<HTMLInputElement>('input[type="file"]')!;
  const click = vi.spyOn(input, 'click');
  btn(node, 'Choose a file')!.click();
  expect(click).toHaveBeenCalled();
});

test('picking a file adopts it and shows its name and point count', async () => {
  const { store, node } = setup();
  const f = copcFile('site.copc.laz');
  await pick(node, f);
  expect(store.get().ownCloud?.name).toBe('site.copc.laz');
  expect(getOwnFile()).toBe(f);
  expect(node.textContent).toContain('site.copc.laz');
  expect(node.textContent).toContain('2 points');
  expect(btn(node, 'Fly to file')?.hasAttribute('hidden')).toBe(false);
  expect(btn(node, 'Remove')?.hasAttribute('hidden')).toBe(false);
});

test('a cancelled picker changes nothing', async () => {
  const { store, node } = setup();
  await pick(node, copcFile('a.copc.laz'));
  const before = store.get().ownCloud;
  await pick(node, null);
  expect(store.get().ownCloud).toBe(before);
  expect(node.textContent).not.toContain('Could not');
});

test.each([
  ['not-copc', () => new File([new Uint8Array(800).map((_, i) => (i * 7) & 255)], 'x.laz'), 'This is not a COPC file. Plain LAS and LAZ files come in a later version.'],
  ['unknown-crs', () => copcFile('x.copc.laz', null), "KLIDAR cannot read this file's coordinate system."],
  ['unreadable', () => copcFile('x.copc.laz').slice(0, 300) as unknown as File, 'Could not read this file.'],
])('%s shows its exact message and keeps the old file', async (_n, make, text) => {
  const { store, node } = setup();
  const old = copcFile('old.copc.laz');
  await pick(node, old);
  await pick(node, make());
  expect(node.textContent).toContain(text);
  expect(store.get().ownCloud?.name).toBe('old.copc.laz');
  expect(getOwnFile()).toBe(old);
});

test('a later good pick clears the message', async () => {
  const { node } = setup();
  await pick(node, copcFile('x.copc.laz', null));
  expect(node.textContent).toContain('coordinate system');
  await pick(node, copcFile('y.copc.laz'));
  expect(node.textContent).not.toContain('coordinate system');
});

test('Fly to file sends klidar:flyto to the middle of the file', async () => {
  const { store, node } = setup();
  await pick(node, copcFile());
  const got: CustomEvent[] = [];
  const on = (e: Event) => got.push(e as CustomEvent);
  window.addEventListener('klidar:flyto', on);
  btn(node, 'Fly to file')!.click();
  window.removeEventListener('klidar:flyto', on);
  const [w, s, e, n] = store.get().ownCloud!.bounds;
  expect(got).toHaveLength(1);
  expect(got[0].detail).toEqual({ lng: (w + e) / 2, lat: (s + n) / 2, zoom: 15 });
});

test('Remove clears the file and the row', async () => {
  const { store, node } = setup();
  await pick(node, copcFile());
  btn(node, 'Remove')!.click();
  expect(store.get().ownCloud).toBeNull();
  expect(getOwnFile()).toBeNull();
  expect(btn(node, 'Remove')?.hasAttribute('hidden')).toBe(true);
  expect(node.textContent).not.toContain('site.copc.laz');
});
