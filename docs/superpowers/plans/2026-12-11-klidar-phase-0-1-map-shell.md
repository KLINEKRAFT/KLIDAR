# KLIDAR Phase 0–1: Endpoint Tests, Map and UI Shell — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a deployed, private KLIDAR web app that opens on a full-screen MapLibre map of 3DEP terrain, with the Gunmetal chamfered UI shell (search, layer chips, button rail, layers sheet, candidate dock with sample data, settings color switcher), plus a written record of which data endpoints work from a browser.

**Architecture:** Vite + TypeScript static front end, no UI framework; small modules that each own one piece of DOM and talk through a tiny store. MapLibre draws terrain from the 3DEP ImageServer through one Vercel proxy function with a host allow-list. Scanning, notebook, context layers, 3D and Canada are later plans.

**Tech Stack:** TypeScript 5, Vite 6, MapLibre GL JS 5, Vitest + jsdom, Vercel Node functions, Geist + Geist Mono (Google Fonts).

**Spec:** `docs/superpowers/specs/2026-12-11-klidar-design.md`

## Global Constraints

- iPhone first: every tap target ≥ 44 px; respect `env(safe-area-inset-*)`; layout must hold at 375 × 667.
- Default theme Gunmetal: background `#0B0F14`, panels `#0E131A` at 90%, text `#E6ECF3`, accent `#D9E8FF`. Also Night ops (accent `#8FE7F2`), Olive drab (accent `#ECE6D2`), Basalt (accent `#B7A9FF`).
- Panels chamfered: 9 px corner cut on cards and buttons, 5 px on chips and tags; no blur, no rounded corners, no shadows.
- Accent is a solid fill used only for the one primary action, the selected candidate, the active layer and new finds; everything else is a hairline outline.
- Fonts: Geist for words, Geist Mono for every number, coordinate and small caps label.
- No share links, no public URLs, nothing sent automatically. The whole site stays behind Vercel deployment protection.
- Analysis math never uses Web Mercator pixels as metres.
- No emojis anywhere in UI copy. Sentence case.

## Review Focus

1. **Terrain service slow or down:** map shows a "Terrain unavailable" panel instead of a black screen; covered in Task 3.
2. **Proxy used as an open relay:** any host not on the allow-list, or a URL with credentials or a non-https scheme, returns 400; covered in Task 2.
3. **Messy coordinate input:** "36.07, -95.08", "36.07 -95.08", "-95.08, 36.07" (swapped), DMS, and out-of-range values; swapped pairs are fixed when unambiguous, impossible values rejected; covered in Task 5.
4. **Panned off coverage (ocean, Mexico, far north):** the "No lidar here" state appears rather than a blank map; covered in Task 3.
5. **Small phone:** at 375 × 667 the collapsed dock, Scan button and rail never overlap; covered in Task 6.

## File Structure

```
index.html                     app shell, font links, meta viewport-fit=cover
vite.config.ts  tsconfig.json  package.json  vercel.json
api/proxy.ts                   allow-listed GET proxy with edge caching
src/main.ts                    boot: theme, map, UI modules
src/state/store.ts             createStore<T>() tiny observable
src/theme/themes.ts            THEMES record, ThemeId type
src/theme/apply.ts             applyTheme(id) → CSS variables, persists choice
src/styles/base.css            tokens, chamfer utilities, type scale
src/map/terrain.ts             exportImageTileUrl(), TERRAIN_VIEWS
src/map/map.ts                 createMap(container, store) → maplibregl.Map
src/map/coverage.ts            isLikelyCovered(lng, lat) coarse bbox check
src/geo/coords.ts              parseCoordinates(text) → LatLng | null
src/ui/searchBar.ts            mountSearchBar(root, store, onGo)
src/ui/rail.ts                 mountRail(root, store)
src/ui/layersSheet.ts          mountLayersSheet(root, store)
src/ui/dock.ts                 mountDock(root, store) collapsed bar + carousel
src/ui/settings.ts             mountSettings(root, store) color switcher
src/ui/status.ts               mountStatus(root, store) unavailable / no-coverage panels
scripts/probe-endpoints.mjs    Phase 0 live CORS/coverage probe
docs/endpoint-tests.md         Phase 0 results
tests/**                       Vitest specs mirroring src/
```

Shared state shape (`src/state/store.ts`), used by every UI task:

```ts
export type TerrainView = 'hillshade' | 'relief' | 'slope';
export type ReliefScale = 5 | 15 | 36;
export interface AppState {
  theme: ThemeId;
  view: TerrainView;
  reliefScale: ReliefScale;
  sunAzimuth: number;          // degrees 0–359, default 315
  exaggeration: number;        // 1–8, default 3
  sheet: 'none' | 'layers' | 'settings' | 'search';
  dock: { expanded: boolean; index: number };
  candidates: Candidate[];     // sample data in this phase
  terrainStatus: 'ok' | 'loading' | 'unavailable' | 'no-coverage';
  center: { lng: number; lat: number };
}
export interface Candidate { id: string; score: number; title: string; sizeM: [number, number]; riseM: number; form: string; alt: string; lng: number; lat: number }
```

---

### Task 0: Phase 0 endpoint probe

**Files:**
- Create: `scripts/probe-endpoints.mjs`, `docs/endpoint-tests.md`

**Interfaces:**
- Produces: `docs/endpoint-tests.md` table: endpoint · CORS for GET · CORS preflight with `Range` · range request honored · note. Task 2's allow-list and Task 3's direct-vs-proxy choice read from it.

- [ ] **Step 1: Write `probe-endpoints.mjs`**
For each endpoint send `GET` with `Origin: https://klidar.vercel.app`, then `OPTIONS` with `Access-Control-Request-Method: GET` and `Access-Control-Request-Headers: range`, then `GET` with `Range: bytes=0-1023`. Record `access-control-allow-origin`, `access-control-allow-headers`, status codes. Endpoints:
  - `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer?f=json`
  - one S1M tile listed under `https://prd-tnm.s3.amazonaws.com/?prefix=StagedProducts/Elevation/S1M/` that covers Tulsa (36.15 N, 95.99 W); also check Osage and Le Flore counties
  - `https://s3-us-west-2.amazonaws.com/usgs-lidar-public/` (one `ept.json` from the hobuinc `resources.geojson` index that covers Tulsa)
  - `https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/5_7-mosaic-1m-dtm.tif`
  - `https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer?f=json`
  - `https://gis.apfo.usda.gov/arcgis/rest/services/NAIP/USDA_CONUS_PRIME/ImageServer?f=json` and `https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/?f=json`
  - `https://sdmdataaccess.nrcs.usda.gov/Spatial/SDM.wms?SERVICE=WMS&REQUEST=GetCapabilities`
  - `https://native-land.ca/api/polygons/geojson/territories?key=$NATIVE_LAND_KEY` (skip with a note if no key)

- [ ] **Step 2: Run it**
Run: `node scripts/probe-endpoints.mjs > docs/endpoint-tests.md`
Expected: a markdown table with one row per endpoint. If the workspace network blocks a host, mark it "blocked from build workspace — run from Vercel" and add a `api/probe` follow-up note; do not guess results.

- [ ] **Step 3: Commit**
```bash
git add scripts/probe-endpoints.mjs docs/endpoint-tests.md
git commit -m "chore: probe data endpoints for CORS and range support"
```

### Task 1: Project scaffold, theme tokens and store

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `vercel.json`, `index.html`, `src/main.ts`, `src/state/store.ts`, `src/theme/themes.ts`, `src/theme/apply.ts`, `src/styles/base.css`
- Test: `tests/state/store.test.ts`, `tests/theme/themes.test.ts`

**Interfaces:**
- Produces: `createStore<T>(initial: T): { get(): T; set(patch: Partial<T>): void; subscribe(fn: (s: T) => void): () => void }`; `type ThemeId = 'gunmetal' | 'nightops' | 'olive' | 'basalt'`; `THEMES: Record<ThemeId, { name: string; bg: string; panel: string; text: string; dim: string; line: string; accent: string; terrainLo: [number,number,number]; terrainHi: [number,number,number] }>`; `applyTheme(id: ThemeId): void` sets `--bg --panel --text --dim --line --accent` on `document.documentElement` and writes `localStorage['klidar.theme']` inside try/catch; `initialState(): AppState`.

- [ ] **Step 1: Failing tests**
```ts
test('store notifies subscribers with merged state', () => {
  const s = createStore({ a: 1, b: 2 }); const seen: any[] = [];
  s.subscribe(v => seen.push(v)); s.set({ b: 3 });
  expect(seen.at(-1)).toEqual({ a: 1, b: 3 });
});
test('gunmetal tokens match spec', () => {
  expect(THEMES.gunmetal).toMatchObject({ bg: '#0B0F14', text: '#E6ECF3', accent: '#D9E8FF' });
  expect(Object.keys(THEMES)).toEqual(['gunmetal','nightops','olive','basalt']);
});
test('applyTheme survives storage that throws', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') });
  expect(() => applyTheme('basalt')).not.toThrow();
  expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#B7A9FF');
});
test('initial state defaults', () => {
  expect(initialState()).toMatchObject({ theme: 'gunmetal', view: 'relief', reliefScale: 15, sunAzimuth: 315, exaggeration: 3, sheet: 'none', dock: { expanded: false, index: 0 } });
});
```
- [ ] **Step 2: Run** `npx vitest run tests/state tests/theme` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the files above. `base.css` defines `--ch: polygon(9px 0,100% 0,100% calc(100% - 9px),calc(100% - 9px) 100%,0 100%,0 9px)` and `--cs` with 5 px, classes `.panel`, `.accent`, `.outline`, `.cap` (Geist Mono 11px, uppercase, letter-spacing .12em). `index.html` uses `viewport-fit=cover`, loads Geist and Geist Mono. `vercel.json` sets the build to `vite build`, output `dist`. Olive and Basalt terrain colours: olive lo `[18,20,13]` hi `[150,152,124]`, basalt lo `[20,18,16]` hi `[168,158,146]`, gunmetal lo `[12,16,22]` hi `[140,156,176]`, nightops lo `[16,17,17]` hi `[168,172,170]`.
- [ ] **Step 4: Run** `npx vitest run && npx vite build` — Expected: tests PASS, build writes `dist/index.html`.
- [ ] **Step 5: Commit** `git commit -m "feat: scaffold KLIDAR app with themes and store"`

### Task 2: Allow-listed proxy function

**Files:**
- Create: `api/proxy.ts`
- Test: `tests/api/proxy.test.ts`

**Interfaces:**
- Produces: `GET /api/proxy?u=<encoded https URL>`; exported pure helper `checkTarget(raw: string): { ok: true; url: URL } | { ok: false; reason: string }`; `ALLOWED_HOSTS: string[]` = `elevation.nationalmap.gov`, `hydro.nationalmap.gov`, `basemap.nationalmap.gov`, `ngmdb.usgs.gov`, `prd-tnm.s3.amazonaws.com`, `s3-us-west-2.amazonaws.com`, `canelevation-dem.s3.ca-central-1.amazonaws.com`, `gis.apfo.usda.gov`, `apps.geo.fpac.usda.gov`, `sdmdataaccess.nrcs.usda.gov`, `datacube.services.geo.ca`. Success responses carry `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800` and pass through `Content-Type`; forwards a client `Range` header.

- [ ] **Step 1: Failing tests**
```ts
test('accepts allow-listed https host', () => expect(checkTarget('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?f=image').ok).toBe(true));
test.each([
  'http://elevation.nationalmap.gov/x', 'https://evil.com/x', 'https://elevation.nationalmap.gov.evil.com/x',
  'https://user:pw@elevation.nationalmap.gov/x', 'file:///etc/passwd', 'not a url', '',
])('rejects %s', raw => expect(checkTarget(raw).ok).toBe(false));
test('handler returns 400 for rejected target', async () => {
  const res = await handler(new Request('https://k/api/proxy?u=https://evil.com/'));
  expect(res.status).toBe(400);
});
test('handler forwards Range and sets cache header', async () => {
  const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('x', { status: 206, headers: { 'content-type': 'image/tiff' } }));
  const res = await handler(new Request('https://k/api/proxy?u=' + encodeURIComponent('https://prd-tnm.s3.amazonaws.com/a.tif'), { headers: { range: 'bytes=0-9' } }));
  expect(f.mock.calls[0][1]?.headers).toMatchObject({ range: 'bytes=0-9' });
  expect(res.headers.get('cache-control')).toContain('s-maxage=86400');
});
```
- [ ] **Step 2: Run** `npx vitest run tests/api` — Expected: FAIL.
- [ ] **Step 3: Implement** `checkTarget` (exact host match against `ALLOWED_HOSTS`, `https:` only, no username/password) and default-exported `handler(req: Request): Promise<Response>` in web-standard form; upstream non-2xx is passed through with its status.
- [ ] **Step 4: Run** `npx vitest run tests/api` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: allow-listed data proxy"`

### Task 3: Terrain map with status states

**Files:**
- Create: `src/map/terrain.ts`, `src/map/map.ts`, `src/map/coverage.ts`, `src/ui/status.ts`
- Test: `tests/map/terrain.test.ts`, `tests/map/coverage.test.ts`, `tests/ui/status.test.ts`

**Interfaces:**
- Consumes: store and `AppState` (Task 1); `/api/proxy` (Task 2) unless `docs/endpoint-tests.md` shows the ImageServer passes CORS, in which case go direct.
- Produces: `exportImageTileUrl(view: TerrainView, opts: { azimuth: number; viaProxy: boolean }): string` — a MapLibre raster tile template using `{bbox-epsg-3857}`, `bboxSR=3857`, `imageSR=3857`, `size=256,256`, `format=png`, `f=image`, and `renderingRule` = `{"rasterFunction":"Hillshade Multidirectional"}` for `hillshade` and `relief`, `{"rasterFunction":"Slope Degrees"}` for `slope` (relief is computed on-device in the scan plan; until then it reuses multidirectional hillshade and the UI labels it "Relief (preview)"). `createMap(container: HTMLElement, store): maplibregl.Map` — starts at Tulsa `{ lng: -95.99, lat: 36.15 }`, zoom 14, swaps the raster source when `view` changes, sets `terrainStatus` to `'unavailable'` after 3 consecutive tile errors and back to `'ok'` on the next tile load. `isLikelyCovered(lng: number, lat: number): boolean` — true inside CONUS bbox `[-125, 24, -66.9, 49.5]` or southern Canada `[-141, 41.7, -52.6, 60]`. `mountStatus(root, store)` shows a panel with copy "Terrain unavailable. Retrying." or "No lidar here. Pan to the US or southern Canada."

- [ ] **Step 1: Failing tests**
```ts
test('hillshade tile url', () => {
  const u = decodeURIComponent(exportImageTileUrl('hillshade', { azimuth: 315, viaProxy: false }));
  expect(u).toContain('3DEPElevation/ImageServer/exportImage');
  expect(u).toContain('bbox={bbox-epsg-3857}'); expect(u).toContain('size=256,256');
  expect(u).toContain('"rasterFunction":"Hillshade Multidirectional"');
});
test('proxied url keeps the bbox placeholder unencoded', () => {
  const u = exportImageTileUrl('slope', { azimuth: 315, viaProxy: true });
  expect(u.startsWith('/api/proxy?u=')).toBe(true); expect(u).toContain('{bbox-epsg-3857}');
});
test.each([[-95.99, 36.15, true], [-79.4, 43.7, true], [-99.1, 19.4, false], [-140, 30, false], [-100, 70, false]])
  ('coverage %f,%f → %s', (lng, lat, want) => expect(isLikelyCovered(lng, lat)).toBe(want));
test('status panel shows copy for each state', () => {
  const s = createStore(initialState()); const root = document.createElement('div'); mountStatus(root, s);
  s.set({ terrainStatus: 'no-coverage' }); expect(root.textContent).toContain('No lidar here');
  s.set({ terrainStatus: 'ok' }); expect(root.textContent).toBe('');
});
```
- [ ] **Step 2: Run** `npx vitest run tests/map tests/ui/status.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Proxy form must place `{bbox-epsg-3857}` outside the encoded part (e.g. `/api/proxy?u=<encoded url without bbox>&bbox={bbox-epsg-3857}` with the function appending `bbox` to the upstream query) — extend `api/proxy.ts` and its test with that one pass-through param. `createMap` checks `isLikelyCovered` on `moveend` and sets `terrainStatus: 'no-coverage'` when false. Basemap under the terrain is a flat `--bg` fill, no third-party style.
- [ ] **Step 4: Run** `npx vitest run` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: terrain map with unavailable and no-coverage states"`

### Task 4: Top bar, chips and rail

**Files:**
- Create: `src/ui/rail.ts`, `src/ui/searchBar.ts` (shell only; parsing is Task 5)
- Test: `tests/ui/rail.test.ts`

**Interfaces:**
- Consumes: store.
- Produces: `mountRail(root, store)` renders three 44 px chamfered buttons with `aria-label`s "Layers", "Compass", "3D view" and three chips "Relief 15m" / "Water" / "Topo 1940"; tapping Layers sets `sheet: 'layers'`; the active-view chip uses `.accent`, others `.outline`; Water and Topo chips render disabled-looking outline with `title="Coming soon"` but stay tappable and do nothing. A fourth top-right button "Menu" sets `sheet: 'settings'`. `mountSearchBar(root, store, onGo: (p: LatLng) => void)` renders the chamfered search field with placeholder "Places or coordinates".

- [ ] **Step 1: Failing tests**
```ts
test('layers button opens the sheet', () => { const s = createStore(initialState()); const r = div(); mountRail(r, s);
  r.querySelector<HTMLButtonElement>('[aria-label="Layers"]')!.click(); expect(s.get().sheet).toBe('layers'); });
test('relief chip label follows scale', () => { const s = createStore(initialState()); const r = div(); mountRail(r, s);
  s.set({ reliefScale: 36 }); expect(r.textContent).toContain('Relief 36m'); });
test('rail buttons meet 44px', () => { const r = div(); mountRail(r, createStore(initialState()));
  r.querySelectorAll('button').forEach(b => expect(b.style.minWidth || getComputedStyle(b).minWidth).toMatch(/44px/)); });
```
- [ ] **Step 2: Run** `npx vitest run tests/ui/rail.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with Tabler outline icons as inline SVG (no icon font).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: search bar shell, layer chips and button rail"`

### Task 5: Coordinate search

**Files:**
- Create: `src/geo/coords.ts`
- Modify: `src/ui/searchBar.ts`
- Test: `tests/geo/coords.test.ts`

**Interfaces:**
- Produces: `type LatLng = { lat: number; lng: number }`; `parseCoordinates(text: string): LatLng | null`. Search bar calls `onGo` on Enter with a parsed point; `main.ts` wires `onGo` to `map.flyTo({ center, zoom: 16 })`. Unparseable input shows inline 13 px text "Enter coordinates like 36.07, -95.08".

- [ ] **Step 1: Failing tests**
```ts
test.each([
  ['36.07, -95.08', { lat: 36.07, lng: -95.08 }],
  ['36.07 -95.08', { lat: 36.07, lng: -95.08 }],
  ['-95.08, 36.07', { lat: 36.07, lng: -95.08 }],             // swapped, unambiguous
  ['36°4\'12"N 95°4\'48"W', { lat: 36.07, lng: -95.08 }],
  ['36.07N 95.08W', { lat: 36.07, lng: -95.08 }],
])('parses %s', (t, want) => { const p = parseCoordinates(t)!; expect(p.lat).toBeCloseTo(want.lat, 4); expect(p.lng).toBeCloseTo(want.lng, 4); });
test.each(['', 'tulsa', '200, 300', '91, 10', '36.07', '12, 34'])('rejects %s', t => expect(parseCoordinates(t)).toBeNull());
```
(`'12, 34'` is ambiguous — both orders valid — and outside North America; reject rather than guess. Accept a swap only when exactly one ordering falls inside lat 14–84, lng −170 to −50.)
- [ ] **Step 2: Run** `npx vitest run tests/geo` — Expected: FAIL.
- [ ] **Step 3: Implement** `parseCoordinates`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: coordinate search"`

### Task 6: Candidate dock (collapsed bar and swipe carousel)

**Files:**
- Create: `src/ui/dock.ts`, `src/data/sampleCandidates.ts`
- Test: `tests/ui/dock.test.ts`

**Interfaces:**
- Consumes: store `candidates`, `dock`.
- Produces: `mountDock(root, store)`. Collapsed: one 52 px bar "N candidates in view" + mono caps "Top · C-01 · 82" + chevron; hidden entirely when `candidates` is empty. Expanded: horizontal scroll-snap carousel, card width `calc(100% - 58px)` so the next card peeks; each card shows id, score (accent), title, `"28×24 m · rise 1.6 m · round"` in Geist Mono, the `alt` line prefixed "Could also be", a solid "Save" and outline "3D" button (both no-ops this phase). Pager squares under the carousel. `dock.index` follows scroll position, clamped to `[0, candidates.length - 1]`. Three sample candidates marked `sample: true` render a small "Sample data" caps tag.

- [ ] **Step 1: Failing tests**
```ts
test('collapsed bar summarises', () => { const s = createStore({ ...initialState(), candidates: SAMPLE }); const r = div(); mountDock(r, s);
  expect(r.textContent).toContain('3 candidates in view'); expect(r.textContent).toContain('C-01 · 82'); });
test('tap expands, index clamps', () => { const s = createStore({ ...initialState(), candidates: SAMPLE }); const r = div(); mountDock(r, s);
  r.querySelector('button')!.click(); expect(s.get().dock.expanded).toBe(true);
  s.set({ dock: { expanded: true, index: 9 } }); expect(r.querySelectorAll('[data-pager].on')[0].getAttribute('data-i')).toBe('2'); });
test('empty candidates hides the dock', () => { const r = div(); mountDock(r, createStore(initialState())); expect(r.children.length).toBe(0); });
test('fits 375x667 without overlap', () => { /* render full shell at 375x667 in jsdom with fixed layout constants;
  assert dock top (667 - safeBottom - 26 - 52) > scan button bottom and rail bottom */ });
```
The last test asserts against the layout constants exported from `src/ui/layout.ts` (`DOCK_BOTTOM = 26`, `DOCK_BAR_H = 52`, `SCAN_GAP = 16`, `RAIL_TOP = 150`, `RAIL_BTN = 44`, `RAIL_GAP = 8`) — create that file in this task and use it in dock, rail and main.
- [ ] **Step 2: Run** `npx vitest run tests/ui/dock.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Scan button (solid accent, "Scan view") sits `SCAN_GAP` above the dock bar and is a no-op showing "Scanning arrives in the next build" this phase.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: floating candidate dock with swipe carousel"`

### Task 7: Layers sheet and settings with color switcher

**Files:**
- Create: `src/ui/layersSheet.ts`, `src/ui/settings.ts`
- Modify: `src/main.ts` (mount everything, restore saved theme)
- Test: `tests/ui/layersSheet.test.ts`, `tests/ui/settings.test.ts`

**Interfaces:**
- Consumes: store, `applyTheme`, `THEMES`.
- Produces: `mountLayersSheet(root, store)` — bottom sheet (chamfered top corners 14 px) with segmented Terrain view (Hillshade, Relief, Slope; Sky view listed but disabled until the scan plan), Scale segment 5 m / 15 m / 36 m, Sun angle slider 0–359 step 1 showing e.g. "315° NW", Exaggeration slider 1–8 step 1 showing "3×", Context rows Water / Historic topo / Aerial photos / Soils each tagged "Coming soon", footer "3DEP · best available". Tapping outside or dragging the handle down sets `sheet: 'none'`. `mountSettings(root, store)` — four theme tiles (Gunmetal selected by default), Units segment Feet/Meters (stored only), About row "KLIDAR v0.1".

- [ ] **Step 1: Failing tests**
```ts
test('scale segment updates store', () => { const s = open('layers'); click(s.root, '15 m'); click(s.root, '36 m'); expect(s.store.get().reliefScale).toBe(36); });
test('sun label shows compass point', () => { const s = open('layers'); s.store.set({ sunAzimuth: 45 }); expect(s.root.textContent).toContain('45° NE'); });
test('choosing Basalt applies theme and stores it', () => { const s = open('settings'); click(s.root, 'Basalt');
  expect(s.store.get().theme).toBe('basalt'); expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#B7A9FF'); });
test('sheet closed renders nothing', () => { const s = open('none'); expect(s.root.textContent).toBe(''); });
```
- [ ] **Step 2: Run** `npx vitest run tests/ui` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run && npx vite build` — Expected: all PASS, build OK.
- [ ] **Step 5: Commit** `git commit -m "feat: layers sheet and settings color switcher"`

### Task 8: Deploy and verify on the phone

**Files:**
- Modify: `README.md` (one paragraph: what KLIDAR is, link to the spec, how to deploy)

- [ ] **Step 1:** Push the branch; open a PR; confirm Vercel builds a preview for project `klidar` (team `colinikline-2717s-projects`) and that deployment protection is on for previews and production.
- [ ] **Step 2:** Screenshot the preview at 390 × 844 and 375 × 667 (headless Chromium): map tiles load over Tulsa, dock collapsed, layers sheet open, Settings with Basalt chosen. Expected: no overlapping controls; terrain visible; fonts are Geist.
- [ ] **Step 3:** Pan the preview to Mexico City (19.43, −99.13). Expected: "No lidar here" panel.
- [ ] **Step 4: Commit** README; Colin checks the preview link on his iPhone.
