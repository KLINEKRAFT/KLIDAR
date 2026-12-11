# KLIDAR Scan Engine and Known Sites Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Scan view read real 1 m elevation for the screen, find mound-shaped rises, and rank them; add a private known-sites list in Supabase that acts as test set, map layer and "Already recorded" filter.

**Architecture:** A pure TypeScript scan module (`src/scan/`) works on a `Grid` of elevations in UTM metres and is tested offline with synthetic terrain and a committed Spiro elevation clip. An elevation module finds the right USGS 1 m tiles through the TNM Access API and reads windows with geotiff.js. A Web Worker runs fetch plus scan; the UI shows real steps, cancel, reticles and cards. Supabase holds `known_sites` behind row-level security.

**Tech Stack:** Vite 6, TypeScript 5.9, MapLibre GL 5, Vitest 3 + jsdom, geotiff.js, proj4, @supabase/supabase-js 2.

**Spec:** `docs/superpowers/specs/2026-12-11-klidar-scan-engine-design.md` (and the main design `docs/superpowers/specs/2026-12-11-klidar-design.md`).

## Global Constraints

- Never commit known-site data other than the public Spiro fixture and its labels. No share links, no public URLs, nothing sent automatically.
- Every candidate is a possibility, never presented as a confirmed site.
- No emojis in UI copy.
- Elevation is processed in native UTM metres, never Web Mercator pixels.
- Scan grids at or under 2048 x 2048 cells.
- Target rises: 0.5 to 4 m tall, 8 to 60 m across. Relief radii 5, 15, 36 m (the app's `ReliefScale`).
- Top 20 candidates per scan.
- Supabase URL and anon key come from `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`; never hard-coded.
- Tap targets at least 44 px.
- Commits: author "Colin Kline" <colin.ikline@gmail.com>, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, on branch `design/scan-engine`.

## Facts verified while planning (2026-12-11)

- Tile names differ by project (`USGS_1M_15_x36y392_OK_Statewide_D22.tif` vs `USGS_one_meter_x35y391_OK_North_Corridor_B4_2017.tif`), so path guessing fails. The TNM Access API (`https://tnmaccess.nationalmap.gov/api/v1/products?datasets=Digital Elevation Model (DEM) 1 meter&bbox=w,s,e,n&prodFormats=GeoTIFF`) returns the right `downloadURL`s and sends `Access-Control-Allow-Origin: *`.
- Spiro (35.3119, -94.5686; UTM 15N 357402 E, 3908761 N) sits in `OK_North_Corridor_B4_2017` tile `x35y391`: 10012 x 10012 Float32, 256 px tiles, LZW, 5 overviews, CORS `*`, Range supported. Nodata is -3.4028e38.
- `hydro.nationalmap.gov` (NHD) timed out from the workspace. Ruling: drainage comes from flow accumulation on the DEM itself; NHD waits for the context-layers phase.

## Review Focus

1. A view straddling two tiles or two projects: the mosaic must be seamless and pick the newest project where they overlap.
2. Nodata runs (water bodies, tile edges): no candidates on filled holes.
3. A flat field with no rises: zero candidates, not twenty weak ones.
4. Cancel mid-scan and immediately rescan: the old result must never land.
5. Signed out or Supabase unreachable: scans still work; known-site features show a plain message.

---

### Task 1: Fixture and grid basics

**Files:**
- Create: `scripts/make-spiro-fixture.mjs`, `tests/fixtures/spiro.json`, `tests/fixtures/spiro.bin.gz`, `src/scan/grid.ts`, `tests/scan/synth.ts`
- Test: `tests/scan/grid.test.ts`
- Modify: `package.json` (add `geotiff`, `proj4`, `@types/proj4`)

**Interfaces:**
- Produces: `interface Grid { w: number; h: number; cell: number; x0: number; y0: number; zone: number; data: Float32Array }` (x0, y0 = UTM of the upper-left cell corner; row 0 is north; NaN = nodata). `fillNoData(g: Grid): Grid`, `smooth3(g: Grid): Grid`, `at(g, col, row): number`.
- Produces (test helper): `synth.flat(w,h)`, `synth.dome(g, cx, cy, radiusM, heightM)`, `synth.ridge(...)`, `synth.pad(...)`, `synth.damAcrossValley(...)`, `synth.bumpField(...)`, `synth.pitMound(...)` all returning or mutating `Grid`; `loadSpiro(): Grid`.

- [ ] **Step 1:** `scripts/make-spiro-fixture.mjs` reads an 800 x 800 m window centred on UTM 357402 E, 3908761 N from the Spiro tile with geotiff.js, stores elevation as Int16 centimetres above the window minimum (nodata = -32768), gzips it to `tests/fixtures/spiro.bin.gz`, and writes `{w,h,cell,x0,y0,zone,minM,source,tileUrl}` to `tests/fixtures/spiro.json`. Run it once. Expected: file under 1.5 MB.
- [ ] **Step 2:** Tests: `fillNoData` replaces NaN islands with neighbour values and leaves real cells unchanged; `smooth3` keeps a flat grid flat and lowers a single spike; `loadSpiro()` returns an 800 x 800 grid with no NaN after `fillNoData` and a height range over 2 m.
- [ ] **Step 3:** Run `npx vitest run tests/scan/grid.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 4:** Implement `src/scan/grid.ts` and `tests/scan/synth.ts`.
- [ ] **Step 5:** Run the test. Expected: PASS. Commit.

### Task 2: Relief and flipped terrain

**Files:** Create `src/scan/relief.ts`, `src/scan/flipFill.ts`. Test `tests/scan/relief.test.ts`.

**Interfaces:**
- Consumes: `Grid`.
- Produces: `meanFilter(g: Grid, radiusM: number): Float32Array` (integral image, O(n)); `localRelief(g: Grid, radiusM: number): Float32Array` (elevation minus mean); `riseHeight(g: Grid): Float32Array` (invert, priority-flood fill, return fill depth = height of each cell above its spill level on the original surface).

- [ ] **Step 1:** Tests: on `synth.dome(r=15 m, h=1.5 m)` the 15 m relief peaks between 0.8 and 1.6 m at the centre and is under 0.05 m on flat ground 60 m away; `riseHeight` at the dome centre is within 0.1 m of 1.5 and zero off the dome; a tilted plane gives zero rise everywhere; a 2048 x 2048 grid runs `localRelief` in under 1.5 s.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Priority-flood uses a binary heap seeded from the grid border.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 3: Blobs and shape metrics

**Files:** Create `src/scan/blobs.ts`. Test `tests/scan/blobs.test.ts`.

**Interfaces:**
- Produces: `interface Blob { id: number; cells: Uint32Array; cx: number; cy: number; areaM2: number; diameterM: number; heightM: number; circularity: number; rectangularity: number; elongation: number; flatTop: number; ditch: number; outline: [number, number][] }` (cx, cy and outline in UTM metres). `findBlobs(g: Grid, rise: Float32Array, minHeightM = 0.3): Blob[]`.

- [ ] **Step 1:** Tests: one dome gives one blob with diameter within 15 % of truth and circularity over 0.8; a pad gives rectangularity over 0.85 and flatTop over 0.7; a ridge gives elongation over 4; a dome with a 0.4 m ring ditch gives ditch over 0.3; blobs under 8 m or over 60 m across are dropped.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement (4-connected labelling, outline by boundary trace simplified to at most 48 points).
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 4: Template check, context penalties, scoring

**Files:** Create `src/scan/template.ts`, `src/scan/context.ts`, `src/scan/score.ts`. Test `tests/scan/score.test.ts`.

**Interfaces:**
- Produces: `domeMatch(g: Grid, b: Blob): number` (0..1 normalised cross-correlation against a cosine dome of the blob's size); `flowAccumulation(g: Grid): Float32Array` (D8 on the filled surface); `penalties(g, blob, all: Blob[], flow): Penalty[]` where `type Penalty = { kind: 'drainage' | 'mima-field' | 'flat-pad' | 'linear-ridge' | 'tree-throw'; weight: number }`; `scoreBlob(blob, persistence: number, match: number, pens: Penalty[]): { score: number; evidence: string[]; alt: string }`.

- [ ] **Step 1:** Tests, one per case, each on synthetic terrain: an isolated dome scores at least 70; a dam across a valley gets `drainage` and scores under 40; eight evenly spaced small bumps get `mima-field`; a pad gets `flat-pad`; a ridge gets `linear-ridge`; a pit beside a small mound gets `tree-throw`; `alt` names the top penalty in plain words ("Pond dam", "Natural mound field", "House or well pad", "Terrace", "Tree throw") and is "Unknown" when there is none.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Weights are named constants at the top of `score.ts`.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 5: Pipeline and the Spiro check

**Files:** Create `src/scan/pipeline.ts`, `tests/fixtures/spiro-labels.json`. Test `tests/scan/pipeline.test.ts`. Modify `src/state/store.ts`.

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces: `type ScanStep = 'fetch' | 'clean' | 'relief' | 'shapes' | 'rank'`; `runPipeline(g: Grid, opts: { known?: KnownPoint[]; signal?: AbortSignal; onStep?: (s: ScanStep, pct: number) => void }): ScanCandidate[]` where `KnownPoint = { id: string; x: number; y: number; radiusM: number }` (UTM) and `ScanCandidate = { x: number; y: number; outline: [number, number][]; score: number; heightM: number; diameterM: number; evidence: string[]; alt: string; recorded: boolean }`. Persistence = number of relief scales (of 5, 15, 36 m) whose relief exceeds 0.25 m at the blob centre. Returns at most 20, sorted by score, none under 30.
- Produces: `Candidate` gains `outline: [number, number][]` (lng/lat), `evidence: string[]`, `recorded: boolean`; `sample` is removed and the three sample candidates are deleted.

- [ ] **Step 1:** Labels: `spiro-labels.json` holds the Spiro mounds' positions from a published site map, each with name, type and source. If no published map gives usable positions, mark the rises visible in the fixture hillshade as provisional and list them for Colin to confirm before tuning (ledger a ruling).
- [ ] **Step 2:** Tests: a flat synthetic grid returns `[]`; a grid with three domes and a dam returns the domes ranked above the dam; a known point on a dome marks it `recorded`; an aborted signal throws `AbortError`; on Spiro the pipeline finishes in under 4 s and the report (caught labels, false hits) is printed. Assert at least half the house-mound labels are caught and false hits are at most 3 per caught label; tighten later.
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Implement, tune constants against Spiro, ledger each tuning change.
- [ ] **Step 5:** Run the full suite. Expected: PASS. Commit.

### Task 6: Elevation fetch

**Files:** Create `src/elevation/tiles.ts`, `src/elevation/read.ts`, `src/geo/utm.ts`. Test `tests/elevation/elevation.test.ts`.

**Interfaces:**
- Produces: `utmZone(lng): number`; `toUtm(lng, lat, zone): [x, y]`; `fromUtm(x, y, zone): [lng, lat]` (proj4, NAD83 UTM). `findTiles(bbox: [w,s,e,n], fetchFn = fetch): Promise<TileRef[]>` where `TileRef = { url: string; project: string; published: string }`, newest first. `readWindow(tiles: TileRef[], win: { x0; y0; w; h; zone }, open = fromUrl): Promise<Grid>` mosaicking tiles, newest wins, nodata to NaN; views clipped to 2048 m by 2048 m around the centre.

- [ ] **Step 1:** Tests with a fake `fetchFn` and a fake `open` built from an in-memory GeoTIFF: two overlapping tiles take the newest; a window across two tiles is seamless; no tiles returns an error with code `no-tiles`; Spiro lng/lat round-trips through UTM within 0.01 m and lands at 357402 E, 3908761 N within 1 m.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 7: Worker, client and scanning panel

**Files:** Create `src/scan/worker.ts`, `src/scan/client.ts`, `src/ui/scanPanel.ts`, `src/map/reticles.ts`. Delete `src/ui/scanPreview.ts` and its tests. Test `tests/ui/scanPanel.test.ts`. Modify `src/main.ts`, `src/ui/dock.ts`, `src/styles/base.css`.

**Interfaces:**
- Produces: `startScan(view: { center; bounds }, known: KnownPoint[]): { done: Promise<Candidate[]>; cancel(): void; onStep(cb) }` (cancel terminates the worker; a cancelled job never writes to the store). `mountScanPanel(root, store, scan = startScan)` keeps the existing look (tracing border, scramble steps) and adds a 44 px Cancel button. Step copy: 'FETCHING ELEVATION · 1 M', 'CLEANING', 'BUILDING RELIEF · 3 SCALES', 'FINDING SHAPES', 'RANKING'. `mountReticles(map, store)` draws corner-bracket reticles with `C-01 · 82` tags; recorded ones are muted and tagged "Already recorded".
- Dock cards show real height, diameter, evidence and "Could also be: {alt}".

- [ ] **Step 1:** Tests with a fake `scan`: steps scramble in order; Cancel removes the panel and leaves candidates unchanged; a cancelled scan resolving late does not touch the store; errors `no-tiles` and network failures show "No 1 m lidar here yet" and "Elevation service not responding. Try again." as toasts; a result of zero shows "No rises found in view".
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; worker bundles via Vite `new Worker(new URL(...), { type: 'module' })`.
- [ ] **Step 4:** Run the suite, `npm run build`, preview at 390 x 844, scan over Spiro, screenshot. Expected: reticles on the Spiro mounds. Commit.

### Task 8: Supabase and known sites

**Files:** Create `supabase/migrations/20261211_known_sites.sql`, `src/data/supabase.ts`, `src/data/knownSites.ts`, `src/ui/signIn.ts`, `src/ui/siteSheet.ts`, `src/map/knownLayer.ts`, `src/data/importSites.ts`. Test `tests/data/knownSites.test.ts`, `tests/data/importSites.test.ts`. Modify `src/ui/settings.ts`, `src/ui/layersSheet.ts`, `src/main.ts`, `.env.example`.

**Interfaces:**
- SQL: table `known_sites (id uuid pk default gen_random_uuid(), owner uuid not null default auth.uid() references auth.users, name text not null, kind text check in ('burial','platform','house','effigy','earthwork','other'), lat double precision not null, lng double precision not null, outline jsonb, size_m real, source text, source_url text, is_test boolean default false, notes text, created_at timestamptz default now(), updated_at timestamptz default now())`; RLS on; one policy per verb, `owner = auth.uid()`.
- Produces: `KnownSite` type matching the table; `listSites()`, `addSite(s)`, `updateSite(id, patch)`, `deleteSite(id)`, each returning `{ data } | { error: 'signed-out' | 'offline' | string }`; `parseImport(text, filename): { sites: NewSite[]; errors: string[] }` for CSV (`name,lat,lng,kind,source,source_url,is_test,notes`) and GeoJSON points or polygons; `toKnownPoints(sites, zone): KnownPoint[]`.
- UI: Settings gains Account (email-link sign-in, sign-out) and Known sites (count, Import). Long-press on the map opens the add-site sheet. Known sites draw as hollow diamonds, toggled in Layers as "Known sites". Tapping one opens its sheet with Edit and Delete.

- [ ] **Step 1:** Tests: CSV and GeoJSON import parse rows and report bad rows by line; a fake Supabase client proves signed-out returns `signed-out` without a network call; `toKnownPoints` matches `toUtm`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The connector cannot reach project `tbmanlryzjvxzybzzhxr`, so the migration is delivered for Colin to run in the SQL editor; sign-ups off and the site URL set to the Vercel domain, also by Colin, listed in the final message.
- [ ] **Step 4:** Run the suite and build. Commit.

### Task 9: Scan accuracy screen

**Files:** Create `src/ui/accuracy.ts`, `src/scan/evaluate.ts`. Test `tests/scan/evaluate.test.ts`. Modify `src/ui/settings.ts`.

**Interfaces:**
- Produces: `evaluate(labels: KnownPoint[], cands: ScanCandidate[]): { caught: string[]; missed: string[]; falseHits: number }` (caught when a candidate centre is within `max(radiusM, 15)` of the label); `runTestSet(sites: KnownSite[], scan): AsyncIterable<SiteResult>` scanning a 600 m window around each `is_test` site. The screen lists each site (caught or missed, false hits) and totals; sites larger than 60 m are shown as "Relief check".

- [ ] **Step 1:** Tests for `evaluate` on hand-made points; `runTestSet` with a fake scan yields one result per test site and skips others.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the full suite, build, screenshots of scan, known sites and accuracy screens. Commit and push.
