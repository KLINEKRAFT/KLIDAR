import { readFileSync } from 'node:fs';
import { fakeCaches } from './fakeCaches';

const ORIGIN = 'https://klidar.vercel.app';

function load(fetcher: (r: Request) => Promise<Response>) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const { api, store } = fakeCaches();
  const self = { location: new URL(ORIGIN), addEventListener: (t: string, fn: (e: unknown) => void) => { handlers[t] = fn; }, skipWaiting: vi.fn(), clients: { claim: vi.fn(async () => {}) } };
  new Function('self', 'caches', 'fetch', readFileSync('public/sw.js', 'utf8'))(self, api, fetcher);
  const pending: Promise<unknown>[] = [];
  const waitUntil = (x: Promise<unknown>) => { pending.push(x); };
  const fire = (url: string, init: { mode?: string; method?: string } = {}) => {
    const request = { url, method: init.method ?? 'GET', mode: init.mode ?? 'cors' } as unknown as Request;
    let p: Promise<Response> | undefined;
    handlers.fetch({ request, respondWith: (x: Promise<Response>) => { p = x; }, waitUntil });
    return p;
  };
  const settle = async () => { while (pending.length) await pending.shift(); };
  const install = () => handlers.install({ waitUntil });
  return { fire, store, api, settle, install };
}

const withType = (r: Response, type: string) => { Object.defineProperty(r, 'type', { value: type }); return r; };
const ok = (body = 'x', type = 'basic') => withType(new Response(body), type);

test('saved tiles are answered from the area caches; unsaved ones go to the network', async () => {
  const fetcher = vi.fn(async () => ok('net', 'cors'));
  const { fire, api } = load(fetcher);
  const tile = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=1,2,3,4';
  await (await api.open('klidar-area-a1')).put(tile, new Response('saved'));
  expect(await (await fire(tile))!.text()).toBe('saved');
  expect(fetcher).not.toHaveBeenCalled();
  expect(await (await fire(tile.replace('1,2', '9,9')))!.text()).toBe('net');
});

test('the API, Supabase and non-GET requests are never touched', () => {
  const { fire } = load(vi.fn());
  expect(fire(`${ORIGIN}/api/hunt-work`)).toBeUndefined();
  expect(fire('https://tbmanlryzjvxzybzzhxr.supabase.co/rest/v1/finds')).toBeUndefined();
  expect(fire(`${ORIGIN}/assets/x.js`, { method: 'POST' })).toBeUndefined();
});

test('the page is fetched fresh when online and served from the shell when offline', async () => {
  let online = true;
  const fetcher = vi.fn(async () => { if (!online) throw new TypeError('offline'); return ok('<html>v2'); });
  const { fire } = load(fetcher);
  expect(await (await fire(`${ORIGIN}/`, { mode: 'navigate' }))!.text()).toBe('<html>v2');
  await new Promise((r) => setTimeout(r, 0));
  online = false;
  expect(await (await fire(`${ORIGIN}/#/notebook`, { mode: 'navigate' }))!.text()).toBe('<html>v2');
});

test('a login redirect is passed through and never stored as the shell', async () => {
  const fetcher = vi.fn(async () => withType(new Response(null), 'opaqueredirect'));
  const { fire, store } = load(fetcher);
  await fire(`${ORIGIN}/`, { mode: 'navigate' });
  expect(store.get('klidar-shell-v1')?.size ?? 0).toBe(0);
});

test('built assets are kept after the first load', async () => {
  const fetcher = vi.fn(async () => ok('js'));
  const { fire } = load(fetcher);
  await fire(`${ORIGIN}/assets/index-abc.js`);
  await fire(`${ORIGIN}/assets/index-abc.js`);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

const site = (files: Record<string, string>) => vi.fn(async (r: Request | string) => {
  const path = new URL(typeof r === 'string' ? r : r.url, ORIGIN).pathname;
  if (!(path in files)) return withType(new Response('nf', { status: 404 }), 'basic');
  return ok(files[path]);
});
const cached = (store: Map<string, Map<string, Response>>) => [...(store.get('klidar-shell-v1')?.keys() ?? [])].map((u) => new URL(u, ORIGIN).pathname).sort();

test('install keeps the page, its files and the chunks they load, so the first visit works offline', async () => {
  const fetcher = site({
    '/': '<script src="/assets/index-a.js"></script><link href="/assets/index-a.css">',
    '/assets/index-a.js': 'import("./assets/scene-a.js");import("./registry-a.js")',
    '/assets/registry-a.js': 'r',
    '/assets/index-a.css': 'body{}',
    '/assets/scene-a.js': 'x',
  });
  const { install, settle, store } = load(fetcher);
  install();
  await settle();
  expect(cached(store)).toEqual(['/', '/assets/index-a.css', '/assets/index-a.js', '/assets/registry-a.js', '/assets/scene-a.js']);
});

test('a new deploy replaces the old files instead of piling them up', async () => {
  const files: Record<string, string> = { '/': '<script src="/assets/index-a.js"></script>', '/assets/index-a.js': 'a' };
  const fetcher = site(files);
  const { install, settle, store, fire } = load(fetcher);
  install();
  await settle();
  files['/'] = '<script src="/assets/index-b.js"></script>';
  files['/assets/index-b.js'] = 'b';
  await fire(`${ORIGIN}/`, { mode: 'navigate' });
  await settle();
  expect(cached(store)).toEqual(['/', '/assets/index-b.js']);
});

test('install also keeps the Geist stylesheet and its font files', async () => {
  const css = 'https://fonts.googleapis.com/css2?family=Geist:wght@400&display=swap';
  const woff = 'https://fonts.gstatic.com/s/geist/v1/a.woff2';
  const fetcher = vi.fn(async (r: Request | string) => {
    const u = typeof r === 'string' ? r : r.url;
    if (u === css) return ok(`@font-face{src:url(${woff}) format('woff2')}`, 'cors');
    if (u === woff) return ok('font', 'cors');
    return ok(`<link href="${css.replace(/&/g, '&amp;')}" rel="stylesheet">`);
  });
  const { install, settle, store } = load(fetcher);
  install();
  await settle();
  expect([...store.get('klidar-shell-v1')!.keys()]).toEqual(expect.arrayContaining([css, woff]));
});

const TILE512 = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=1,2,3,4&size=512,512&f=image';
const img = (body: string) => withType(new Response(body, { headers: { 'content-type': 'image/png' } }), 'cors');

test('viewed terrain tiles are kept so a second visit is instant', async () => {
  const fetcher = vi.fn(async () => img('net'));
  const { fire, settle } = load(fetcher);
  expect(await (await fire(TILE512))!.text()).toBe('net');
  await settle();
  expect(await (await fire(TILE512))!.text()).toBe('net');
  expect(fetcher).toHaveBeenCalledTimes(1);
  // Errors are not kept.
  const bad = vi.fn(async () => withType(new Response('{}', { status: 500, headers: { 'content-type': 'application/json' } }), 'cors'));
  const two = load(bad);
  await two.fire(TILE512.replace('1,2', '5,5'));
  await two.settle();
  await two.fire(TILE512.replace('1,2', '5,5'));
  expect(bad).toHaveBeenCalledTimes(2);
});

test('offline, an area saved with the older 256 px tiles still answers', async () => {
  const fetcher = vi.fn(async () => { throw new TypeError('offline'); });
  const { fire, api } = load(fetcher);
  await (await api.open('klidar-area-a1')).put(TILE512.replace('size=512,512', 'size=256,256'), new Response('saved256'));
  expect(await (await fire(TILE512))!.text()).toBe('saved256');
});
