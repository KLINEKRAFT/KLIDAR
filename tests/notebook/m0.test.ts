import { readFileSync, readdirSync } from 'node:fs';
import { createFindsService } from '../../src/notebook/service';
import { findsCsv } from '../../src/notebook/export';
import { mountExportSheet } from '../../src/notebook/exportSheet';
import { mountFindSheet } from '../../src/notebook/findSheet';
import { captureFind, snapshotFind } from '../../src/notebook/snapshot';
import { afterScan } from '../../src/notebook/sync';
import { notebookError } from '../../src/notebook/types';
import { windowForView } from '../../src/elevation/window';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { CANDS } from '../ui/fakeCandidates';
import { fakeClient } from './fakeClient';
import { fakeFinds, mkFind } from './fakeFinds';

const toasts = () => { const seen: string[] = []; window.addEventListener('klidar:toast', (e) => seen.push(String((e as CustomEvent).detail))); return seen; };
const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
const latestMigration = () => {
  const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort();
  return files.map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n');
};

describe('M0 migration', () => {
  const sql = latestMigration();
  it('numbers finds from a per-owner counter, so deleting the highest find never reuses its number', () => {
    expect(sql).toMatch(/create table if not exists public\.find_counters/);
    expect(sql).toMatch(/alter table public\.find_counters enable row level security/);
    expect(sql).toMatch(/function public\.next_find_seq\(\)[\s\S]*?insert into public\.find_counters/);
  });
  it('pins search_path on both functions', () => {
    expect(sql).toMatch(/function public\.next_find_seq\(\)[^$]*set search_path = ''/);
    expect(sql).toMatch(/function public\.finds_touch\(\)[^$]*set search_path = ''/);
  });
});

describe('remove', () => {
  it('deletes the snapshot rows and files, including an orphaned file, before the find', async () => {
    const { client, calls } = fakeClient({ files: ['1.jpg', 'orphan.jpg'], rows: { find_snapshots: [{ id: 's1', path: 'uid-1/f1/1.jpg' }] } });
    expect(await createFindsService(client).remove('f1')).toEqual({ data: null });
    const ops = calls.map((c) => `${c.op}:${c.table}`);
    expect(ops).toContain('delete:find_snapshots');
    expect(ops.indexOf('delete:find_snapshots')).toBeLessThan(ops.indexOf('remove:find-snapshots'));
    expect(ops.indexOf('remove:find-snapshots')).toBeLessThan(ops.indexOf('delete:finds'));
    expect(calls.find((c) => c.op === 'remove')!.args).toEqual(['uid-1/f1/1.jpg', 'uid-1/f1/orphan.jpg']);
  });
  it('stops before deleting the find when the files cannot be removed', async () => {
    const { client, calls } = fakeClient({ files: ['1.jpg'], failRemove: true });
    const r = await createFindsService(client).remove('f1');
    expect('error' in r).toBe(true);
    expect(calls.map((c) => `${c.op}:${c.table}`)).not.toContain('delete:finds');
  });
});

describe('find sheet', () => {
  it('stops listening for snapshot-saved once it closes', async () => {
    const A = mkFind({ id: 'a' });
    const svc = fakeFinds({}, [A]);
    const store = createStore<AppState>({ ...initialState(), account: { email: 'c@x' }, finds: [A], findId: 'a', sheet: 'find' });
    mountFindSheet(document.createElement('div'), store, svc);
    await vi.waitFor(() => expect(svc.snapshots).toHaveBeenCalledTimes(1));
    store.set({ sheet: 'none' as AppState['sheet'] });
    window.dispatchEvent(new CustomEvent('klidar:snapshot-saved', { detail: 'a' }));
    await new Promise((r) => setTimeout(r, 10));
    expect(svc.snapshots).toHaveBeenCalledTimes(1);
  });
  it('says the notebook cannot be reached when offline', async () => {
    const seen = toasts();
    const A = mkFind({ id: 'a' });
    const svc = fakeFinds({ update: vi.fn(async () => ({ error: 'offline' })) }, [A]);
    const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [A], findId: 'a', sheet: 'find' as const });
    const root = document.createElement('div');
    mountFindSheet(root, store, svc);
    btn(root, 'Promising').click();
    await vi.waitFor(() => expect(seen).toContain("Can't reach the notebook right now"));
  });
});

it('notebookError maps offline to the notebook message and leaves other errors to the fallback', () => {
  expect(notebookError('offline', 'Could not save. Try again.')).toBe("Can't reach the notebook right now");
  expect(notebookError('duplicate key', 'Could not save. Try again.')).toBe('Could not save. Try again.');
});

describe('CSV', () => {
  it('neutralises cells that a spreadsheet would run as a formula', () => {
    const csv = findsCsv([mkFind({ notes: '=HYPERLINK("x")', alt: '+1', status: 'new' }), mkFind({ notes: '-2', alt: '@SUM(A1)' })]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(",'+1,");
    expect(csv).toContain("'-2");
    expect(csv).toContain("'@SUM(A1)");
    // Plain negative coordinates are numbers, not text, so they keep their sign.
    expect(csv).toContain(',-94.570000,');
  });
});

it('export sheet exports the finds held when Export is pressed, not when the sheet opened', async () => {
  const A = mkFind({ id: 'a', seq: 1 }), B = mkFind({ id: 'b', seq: 2 });
  const svc = fakeFinds({}, [A, B]);
  const store = createStore<AppState>({ ...initialState(), sheet: 'export', finds: [A], account: { email: 'c@x' } } as AppState);
  const root = document.createElement('div');
  mountExportSheet(root, store, svc);
  store.set({ finds: [A, B] });
  (URL as unknown as { createObjectURL: unknown }).createObjectURL = () => 'blob:x';
  (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = () => {};
  btn(root, 'ZIP (CSV, GeoJSON, images)').click();
  await vi.waitFor(() => expect(svc.snapshots).toHaveBeenCalledTimes(2));
});

describe('snapshot from the find sheet', () => {
  const map = (inView: boolean) => ({
    getBounds: () => ({ contains: () => inView }),
    getZoom: () => 16,
    jumpTo: vi.fn(),
  });
  it('jumps to a find that is off screen, then captures and announces the saved snapshot', async () => {
    const f = mkFind({ id: 'a' });
    const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [f] });
    const m = map(false);
    const capture = vi.fn(async () => true);
    const saved: string[] = [];
    window.addEventListener('klidar:snapshot-saved', (e) => saved.push((e as CustomEvent).detail));
    await snapshotFind(m as never, store, fakeFinds(), 'a', capture);
    expect(m.jumpTo).toHaveBeenCalledWith({ center: [f.lng, f.lat], zoom: 16 });
    expect(m.jumpTo.mock.invocationCallOrder[0]).toBeLessThan(capture.mock.invocationCallOrder[0]);
    expect(saved).toContain('a');
  });
  it('does not move a map that already shows the find, and stays quiet when capture fails', async () => {
    const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [mkFind({ id: 'b' })] });
    const m = map(true);
    const saved: string[] = [];
    window.addEventListener('klidar:snapshot-saved', (e) => saved.push((e as CustomEvent).detail));
    await snapshotFind(m as never, store, fakeFinds(), 'b', vi.fn(async () => false));
    expect(m.jumpTo).not.toHaveBeenCalled();
    expect(saved).not.toContain('b');
  });
  it('a second Snapshot tap while one is still being taken does not capture twice', async () => {
    const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [mkFind({ id: 'c' })] });
    let finish!: (ok: boolean) => void;
    const capture = vi.fn(() => new Promise<boolean>((r) => { finish = r; }));
    const first = snapshotFind(map(true) as never, store, fakeFinds(), 'c', capture);
    expect(await snapshotFind(map(true) as never, store, fakeFinds(), 'c', capture)).toBe(false);
    expect(capture).toHaveBeenCalledTimes(1);
    finish(true);
    expect(await first).toBe(true);
    // Once it has finished, another snapshot can be taken.
    const again = snapshotFind(map(true) as never, store, fakeFinds(), 'c', capture);
    expect(capture).toHaveBeenCalledTimes(2);
    finish(true);
    await again;
  });
  it('captureFind no longer asks for a repaint', async () => {
    const triggerRepaint = vi.fn();
    const m = {
      loaded: () => true, areTilesLoaded: () => true, once: () => {}, triggerRepaint,
      getCanvas: () => ({ width: 780, height: 1688 }), getContainer: () => ({ clientWidth: 390, clientHeight: 844 }),
      project: () => ({ x: 1, y: 1 }), unproject: () => ({ distanceTo: () => 100 }),
    };
    const store = createStore({ ...initialState(), account: { email: 'c@x' } });
    await captureFind(m as never, mkFind(), store, fakeFinds(), vi.fn(async () => new Blob(['x'])));
    expect(triggerRepaint).not.toHaveBeenCalled();
  });
});

it('after a scan: a service whose updates hang never marks finds missing and never blocks results', async () => {
  const onC1 = mkFind({ id: 'a', lat: CANDS[0].lat, lng: CANDS[0].lng });
  const svc = fakeFinds({ update: vi.fn(() => new Promise<never>(() => {})) }, [onC1]);
  const store = createStore({ ...initialState(), account: { email: 'c@x' }, finds: [onC1] });
  const out = await afterScan(store, svc, CANDS, windowForView([-94.6, 35.29, -94.55, 35.33]));
  expect(out[0]).toMatchObject({ findId: 'a' });
  await vi.waitFor(() => expect(svc.update).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 20));
  expect(svc.markMissing).not.toHaveBeenCalled();
});

it('CI runs the tests and the build on every pull request', () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  expect(yml).toMatch(/pull_request/);
  expect(yml).toMatch(/npm test/);
  expect(yml).toMatch(/npm run build/);
});
