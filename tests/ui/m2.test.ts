import { mountFirstLaunch } from '../../src/ui/firstLaunch';
import { mountSettings } from '../../src/ui/settings';
import { mountLawsSheet } from '../../src/ui/lawsSheet';
import { mountSearchBar } from '../../src/ui/searchBar';
import { mountNoCoverage } from '../../src/ui/noCoverage';
import { addRecent, loadRecent } from '../../src/ui/recent';
import { runScan } from '../../src/ui/scanPanel';
import { nearestBox, coverageNear } from '../../src/elevation/coverage';
import { createStore, initialState, type AppState } from '../../src/state/store';
import { ENGINE_VERSION } from '../../src/scan/pipeline';
import type { ScanJob } from '../../src/scan/client';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };
const btn = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text)!;
const fakeSites = { configured: false } as never;

describe('first launch', () => {
  it('blocks the map with the legal ground rules until acknowledged, once', () => {
    const s = mem();
    const store = createStore<AppState>(initialState());
    const root = document.createElement('div');
    mountFirstLaunch(root, store, s);
    const scr = root.querySelector('.first-launch')!;
    expect(scr.getAttribute('role')).toBe('dialog');
    const t = scr.textContent!;
    expect(t).toContain('21 O.S. 1168');
    expect(t).toContain('53 O.S. 361');
    expect(t).toContain('ARPA');
    expect(t).toContain('(405) 325-7211');
    expect(t).toMatch(/possibilit/i);
    expect(t).toMatch(/never dig/i);
    btn(root, 'I understand').click();
    expect(root.querySelector('.first-launch')).toBeNull();
    const again = document.createElement('div');
    mountFirstLaunch(again, store, s);
    expect(again.querySelector('.first-launch')).toBeNull();
  });
});

describe('settings', () => {
  const open = () => {
    const store = createStore<AppState>({ ...initialState(), sheet: 'settings', lastSources: ['OK_Statewide_D22'] });
    const root = document.createElement('div');
    const cleared: number[] = [];
    mountSettings(root, store, fakeSites, { clearCache: async () => { cleared.push(1); return 2; } });
    return { store, root, cleared };
  };
  it('coordinate format and scan sensitivity are set from Settings', () => {
    const { store, root } = open();
    btn(root, 'UTM').click();
    expect(store.get().coordFormat).toBe('utm');
    btn(root, 'More').click();
    expect(store.get().sensitivity).toBe('high');
    expect(root.textContent).toContain('score 20+');
  });
  it('shows the data source of the last scan and the versions', () => {
    const { root } = open();
    expect(root.textContent).toContain('OK_Statewide_D22');
    expect(root.textContent).toContain(`Engine ${ENGINE_VERSION}`);
    expect(root.textContent).toMatch(/KLIDAR v\d+\.\d+\.\d+/);
  });
  it('clears the cache and opens laws and reporting', async () => {
    const { root, store, cleared } = open();
    btn(root, 'Clear cache').click();
    await vi.waitFor(() => expect(cleared).toEqual([1]));
    btn(root, 'Laws and reporting').click();
    expect(store.get().sheet).toBe('laws');
  });
});

it('laws sheet names the laws and the Survey phone number', () => {
  const store = createStore<AppState>({ ...initialState(), sheet: 'laws' });
  const root = document.createElement('div');
  mountLawsSheet(root, store);
  expect(root.textContent).toContain('(405) 325-7211');
  expect(root.textContent).toContain('Burial Desecration');
  expect(root.querySelector('a[href="tel:+14053257211"]')).not.toBeNull();
});

describe('search', () => {
  const setup = (plss: ReturnType<typeof vi.fn> = vi.fn(async () => ({ data: { lat: 36.01, lng: -95.99, label: 'S12 T19N R12E' } }))) => {
    const store = createStore<AppState>(initialState());
    const root = document.createElement('div');
    const s = mem();
    const go: unknown[] = [];
    mountSearchBar(root, store, (p) => go.push(p), { plss: plss as never, storage: s });
    const input = root.querySelector('input')!;
    const enter = (v: string) => { input.value = v; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); };
    return { root, input, enter, go, s, plss };
  };
  it('finds an Oklahoma section and remembers it as a recent spot', async () => {
    const { enter, go, s } = setup();
    enter('S12 T19N R12E');
    await vi.waitFor(() => expect(go).toEqual([{ lat: 36.01, lng: -95.99 }]));
    expect(loadRecent(s)[0]).toMatchObject({ label: 'S12 T19N R12E', lat: 36.01 });
  });
  it('coordinates still work and are remembered', () => {
    const { enter, go, s } = setup();
    enter('36.07, -95.08');
    expect(go).toEqual([{ lat: 36.07, lng: -95.08 }]);
    expect(loadRecent(s)).toHaveLength(1);
  });
  it('a section that is not found says so', async () => {
    const { enter, root } = setup(vi.fn(async () => ({ error: 'not-found' })));
    enter('S12 T99N R12E');
    await vi.waitFor(() => expect(root.textContent).toContain('No section found'));
  });
  it('focusing an empty search lists recent spots; tapping one goes there', () => {
    const { input, root, go, s } = setup();
    addRecent({ label: 'Spot A', lat: 35.3, lng: -94.5 }, s);
    input.dispatchEvent(new Event('focus'));
    const spot = [...root.querySelectorAll<HTMLButtonElement>('.recent button')].find((b) => b.textContent?.includes('Spot A'))!;
    spot.dispatchEvent(new MouseEvent('mousedown'));
    expect(go).toEqual([{ lat: 35.3, lng: -94.5 }]);
  });
  it('recent spots keep the last 8 and drop repeats', () => {
    const s = mem();
    for (let i = 0; i < 10; i++) addRecent({ label: `P${i}`, lat: 35 + i, lng: -95 }, s);
    addRecent({ label: 'P9 again', lat: 44, lng: -95 }, s);
    const r = loadRecent(s);
    expect(r).toHaveLength(8);
    expect(r[0].label).toBe('P9 again');
    expect(r.filter((x) => x.lat === 44)).toHaveLength(1);
  });
});

describe('no coverage', () => {
  const box = (w: number, s: number) => ({ w, s, e: w + 0.1, n: s + 0.1 });
  it('nearestBox picks the closest tile footprint with distance and direction', () => {
    const n = nearestBox({ lat: 35, lng: -100 }, [box(-99, 35), box(-100.5, 35.3)])!;
    expect(n.lng).toBeCloseTo(-100.45, 2);
    expect(n.km).toBeGreaterThan(30);
    expect(n.dir).toBe('NW');
    expect(nearestBox({ lat: 35, lng: -100 }, [])).toBeNull();
  });
  it('coverageNear widens the search until it finds 1 m tiles', async () => {
    const calls: string[] = [];
    const f = vi.fn(async (u: string) => {
      calls.push(u);
      const items = calls.length < 2 ? [] : [{ downloadURL: 'x.tif', boundingBox: { minX: -99.2, maxX: -99.1, minY: 35, maxY: 35.1 } }];
      return new Response(JSON.stringify({ items }));
    });
    const r = await coverageNear({ lat: 35, lng: -100 }, f as never);
    expect('data' in r && r.data.boxes).toHaveLength(1);
    expect('data' in r && r.data.nearest?.dir).toBe('E');
    expect(calls).toHaveLength(2);
  });
  it('the screen shows the outline note and a nearest coverage button that flies there', async () => {
    const store = createStore<AppState>({ ...initialState(), noCoverage: { lat: 35, lng: -100 } });
    const root = document.createElement('div');
    const flown: unknown[] = [];
    mountNoCoverage(root, store, { find: async () => ({ data: { boxes: [box(-99.2, 35)], nearest: { lat: 35.05, lng: -99.15, km: 77, dir: 'E' } } }), flyTo: (p) => flown.push(p) });
    expect(root.textContent).toContain('No 1 m lidar here yet');
    await vi.waitFor(() => expect(btn(root, 'Nearest coverage · 77 km E')).toBeTruthy());
    expect(store.get().coverageBoxes).toHaveLength(1);
    btn(root, 'Nearest coverage · 77 km E').click();
    expect(flown).toEqual([{ lat: 35.05, lng: -99.15 }]);
    expect(store.get().noCoverage).toBeNull();
  });
  it('a scan with no 1 m tiles opens the no-coverage screen', async () => {
    const store = createStore<AppState>({ ...initialState(), terrainStatus: 'ok' });
    const job: ScanJob = { done: Promise.reject(Object.assign(new Error('none'), { code: 'no-tiles' })), cancel: () => {}, onStep: () => {} };
    job.done.catch(() => {});
    await runScan(document.createElement('div'), store, { bounds: [-100.1, 34.9, -99.9, 35.1] }, { scan: () => job });
    expect(store.get().noCoverage).toEqual({ lat: 35, lng: -100 });
  });
  it('a scan passes the sensitivity cutoff to the worker and records its sources', async () => {
    const store = createStore<AppState>({ ...initialState(), terrainStatus: 'ok', sensitivity: 'low' });
    let seen: unknown;
    const job: ScanJob & { sources?: string[] } = { done: Promise.resolve([]), cancel: () => {}, onStep: () => {}, sources: () => ['OK_3County_2017'] } as never;
    await runScan(document.createElement('div'), store, { bounds: [0, 0, 1, 1] }, { scan: (v) => { seen = v; return job; } });
    expect(seen).toMatchObject({ minScore: 45 });
    expect(store.get().lastSources).toEqual(['OK_3County_2017']);
  });
});
