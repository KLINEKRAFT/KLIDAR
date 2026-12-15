# Mound Pins with 3D Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A saved known site opens as a 3D point cloud sized to it, shows how the engine did on it, and a file of confirmed public mounds can be imported (and re-imported) without duplicates.

**Architecture:** Mounds are ordinary `known_sites` rows, so the map layer, the sheet and the accuracy test already cover them. The work is small additions: two nullable engine columns, an optional box size carried from the page state to the point reader, a 3D button and two lines on the known-site sheet, an import that updates by `ext_id`, and a profile button that fits the map to a park's mounds. Mound positions never enter git.

**Tech Stack:** TypeScript 5.9, plain DOM (`el()`), MapLibre GL 5, supabase-js 2, Vitest 3 with jsdom.

**Spec:** `docs/superpowers/specs/2026-12-15-mound-pins-3d-design.md`

## Global Constraints

- Mound and known-site positions are never committed: not in fixtures, tests, docs, commit messages or the PR text. Tests use made-up coordinates.
- `known_sites` stays owner-only. The migration is safe to re-run (`add column if not exists`) and is committed to `supabase/migrations/`.
- The Mac connector (`mcp/`) is not changed and writes nothing to Supabase.
- Accent fill only on the one primary action; the 3D and "Mounds on the map" buttons are `outline cap`.
- Geist Mono (`mono` class) for every number and coordinate.
- No copy that encourages visiting, digging or sharing a location.
- No emojis.
- Tests first. `npm test` and `npx tsc --noEmit` clean before each commit.
- Commits: `git commit --author="Colin Kline <colin.ikline@gmail.com>" -m "<msg>" -m "Co-Authored-By: Claude <noreply@anthropic.com>"`.
- Branch `claude/mound-pins-3d` (it already holds the spec and this plan). One PR. Merge only when Colin says so.
- Values this plan fixes where the spec left them open: box margin 1.6, box cap 600 m, `ext_id` form `US-nnn:<suffix>` with a lower-case `a-z0-9-` suffix, engine line on the sheet only (no mark on the map pin).

## Review Focus

1. **The same mound file imported twice, or imported again after edits.** Rows with an `ext_id` already saved are updated; nothing is duplicated. Test: Task 4.
2. **A known site with no size, or a town-level one.** No size opens the usual 150 m box. A site whose `precision_m` is above 15 has no 3D button, since its point is a town, not a mound. Tests: Tasks 2 and 3.
3. **The largest box (600 m).** The reader still thins to 600,000 points, and the slice slider and the info line follow the box actually read, not the constant 150. Test: Task 2.
4. **A result from an older engine, and a miss.** The sheet shows the version stored with the result, not the current one. A stored version with no score reads "missed" and is not hidden. Test: Task 1.
5. **Signed out, or no mound rows for a park.** The profile page shows no "Mounds on the map" button and the sheet is unchanged. Test: Task 6.

---

### Task 1: Engine columns and small helpers

**Files:**
- Create: `supabase/migrations/20261215_known_site_engine.sql`
- Modify: `src/data/knownSites.ts`
- Test: `tests/data/knownSites.test.ts`, `tests/supabase/migrations.test.ts`

**Interfaces:**
- Produces:
  - `KnownSite.engine_score?: number | null` and `KnownSite.engine_version?: string | null`
  - `engineLine(s: Pick<KnownSite, 'engine_score' | 'engine_version'>): string | null`
  - `parkId(extId?: string | null): string | null`
  - `boundsOf(sites: Pick<KnownSite, 'lat' | 'lng'>[]): [number, number, number, number] | null` (west, south, east, north)

- [ ] **Step 1: Check the table first (read-only).** Through the Supabase connection run `select count(*) as total, count(*) filter (where precision_m > 15) as town_level, count(*) filter (where ext_id ~* '^US-[0-9]{3}$') as park_rows from public.known_sites;`. Keep the three counts for the PR text. Change no rows: existing park rows stay as they are, and mound rows use a suffixed `ext_id`, so they cannot collide.
- [ ] **Step 2: Write the failing tests**
  - `engineLine({ engine_version: '0.8.1', engine_score: 67 })` is `'Engine 0.8.1 · found · score 67'`.
  - `engineLine({ engine_version: '0.8.1', engine_score: null })` is `'Engine 0.8.1 · missed'`.
  - `engineLine({ engine_version: null, engine_score: 67 })` and `engineLine({})` are `null`.
  - `engineLine({ engine_version: '0.8.1', engine_score: 66.6 })` ends with `'score 67'`.
  - `parkId('US-001')`, `parkId('us-001:craig')` and `parkId(' US-001:mound-12 ')` are `'US-001'`.
  - `parkId('US-01')`, `parkId('US-001:')`, `parkId('US-001:Craig Mound')`, `parkId(null)` and `parkId('K-7')` are `null`.
  - `boundsOf([{ lat: 1, lng: 5 }, { lat: 3, lng: 2 }])` is `[2, 1, 5, 3]`; `boundsOf([])` is `null`.
  - Migrations test: `20261215_known_site_engine.sql` contains `add column if not exists engine_score` and `add column if not exists engine_version`, and no `drop`.
- [ ] **Step 3:** Run `npx vitest run tests/data/knownSites.test.ts tests/supabase/migrations.test.ts`. Expected: FAIL, `engineLine is not a function`.
- [ ] **Step 4: Implement.** The migration:

```sql
alter table public.known_sites add column if not exists engine_score real;
alter table public.known_sites add column if not exists engine_version text;
```

  `parkId` matches `/^(US-\d{3})(?::[a-z0-9-]+)?$/i` on the trimmed value and returns the park part in upper case.
- [ ] **Step 5:** Run the tests and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6:** Apply the migration with `apply_migration`, then run `get_advisors` and fix anything new.
- [ ] **Step 7:** Commit: "Record the engine result on known sites".

### Task 2: A box size for the 3D view

**Files:**
- Modify: `src/pointcloud/read.ts`, `src/pointcloud/types.ts`, `src/pointcloud/worker.ts`, `src/pointcloud/client.ts`, `src/pointcloud/page.ts`, `src/state/store.ts`
- Test: `tests/pointcloud/read.test.ts`, `tests/pointcloud/client.test.ts`, `tests/pointcloud/page.test.ts`

**Interfaces:**
- Produces:
  - `BOX_MARGIN = 1.6` and `BOX_MAX_M = 600` in `read.ts`
  - `boxSizeFor(sizeM?: number | null): number` in `read.ts`: `BOX_M` when there is no size, otherwise `sizeM * BOX_MARGIN` rounded to a whole metre and held between `BOX_M` and `BOX_MAX_M`
  - `PointSet.boxM: number`: the side of the box that was read, set by `readPointsInBox`
  - `PointsIn.sizeM?: number` (worker message)
  - `loadPoints(lat, lng, onProgress, deps: { datasets?; worker?; sizeM?: number })`
  - `PointsDeps.load(lat, lng, onProgress, sizeM?: number)`
  - `Page` points variant: `{ name: 'points'; lat: number; lng: number; label: string; sizeM?: number }`
- Rules:
  - The worker message carries `sizeM` only when one was given, so the existing message test stays as it is.
  - The page's open key includes `sizeM`, so the same spot at another size reloads.
  - Once points arrive, the slice position slider runs from `-boxM / 2` to `boxM / 2` and the info line says `${boxM} m box`.
  - The three existing openers (dock, rail, candidate sheet) pass no size and keep 150 m.

- [ ] **Step 1: Write the failing tests**
  - `boxSizeFor(undefined)`, `boxSizeFor(null)`, `boxSizeFor(0)` and `boxSizeFor(40)` are `150`; `boxSizeFor(200)` is `320`; `boxSizeFor(1000)` is `600`.
  - `readPointsInBox(..., { sizeM: 320 })` resolves with `boxM: 320`; with no `sizeM`, `boxM: 150` (extend the fake-decoder test already in `read.test.ts`).
  - `loadPoints(36, -96, () => {}, { datasets, worker, sizeM: 320 })` posts `{ lat: 36, lng: -96, datasets: [...], sizeM: 320 }`.
  - Page: with `page: { name: 'points', lat: 36.15, lng: -95.99, label: 'A', sizeM: 320 }` and points whose `boxM` is 320, `load` is called with a fourth argument of `320`, the info text contains `'320 m box'`, and the slice position input has `min="-160"` and `max="160"`.
  - Page: setting the same `lat` and `lng` with `sizeM: 600` calls `load` a second time.
  - Page: the existing tests (no `sizeM`) still show `'150 m box'`.
- [ ] **Step 2:** Run `npx vitest run tests/pointcloud`. Expected: FAIL.
- [ ] **Step 3:** Implement the interfaces and rules above.
- [ ] **Step 4:** Run `npx vitest run tests/pointcloud` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Let the 3D view read a box sized to the site".

### Task 3: 3D and the engine line on the known-site sheet

**Files:**
- Modify: `src/ui/siteSheet.ts`
- Test: `tests/ui/sites.test.ts`

**Interfaces:**
- Consumes: `engineLine`, `parkId` (Task 1); `boxSizeFor` and the `sizeM` page field (Task 2).
- Behaviour, signed in only (the signed-out sheet does not change):
  - Under the coordinates, a facts line (`mono hint`): the town and state joined with `', '`, then `'<n> m across'` from `size_m` rounded, the two joined with `' · '`. Left out when the site has none of them.
  - Under that, the engine line (`mono hint`), from `engineLine`. Left out when it returns `null`.
  - A `3D` button (`outline cap`) on a saved site whose `precision_m` is 15 or less. A tap sets `{ sheet: 'none', siteDraft: null, page: { name: 'points', lat, lng, label: <name, or 'Known site'>, sizeM: boxSizeFor(size_m) } }`.
  - View profile shows when `parkId(ext_id)` is not `null`, and opens the slug `parkId(ext_id).toLowerCase()`.
  - Button order: 3D, View profile, Save, Delete.

- [ ] **Step 1: Write the failing tests**
  - A saved site `{ id, name: 'Mound A', lat: 1.5, lng: 2.5, precision_m: 15, size_m: 200 }` shows a `3D` button; a tap leaves `page` equal to `{ name: 'points', lat: 1.5, lng: 2.5, label: 'Mound A', sizeM: 320 }` and `sheet` equal to `'none'`.
  - The same site with no `size_m` opens with `sizeM: 150`.
  - A saved site with `precision_m: 5000` has no `3D` button. A new, unsaved site has none either.
  - `engine_version: '0.8.1', engine_score: 67` shows the text `Engine 0.8.1 · found · score 67`; with `engine_score: null`, `Engine 0.8.1 · missed`; with no version, no element contains `Engine`.
  - `town: 'T', state: 'OK', size_m: 33.6` shows `T, OK · 34 m across`.
  - `ext_id: 'US-001:craig'` shows View profile and a tap sets `page` to `{ name: 'site', slug: 'us-001' }`; `ext_id: 'K-7'` shows none.
- [ ] **Step 2:** Run `npx vitest run tests/ui/sites.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the behaviour above.
- [ ] **Step 4:** Run the test and `npx tsc --noEmit`. Expected: PASS. Check the sheet at 390 x 844 at 2x: the four buttons fit the row or wrap cleanly.
- [ ] **Step 5:** Commit: "Open a known site in 3D and show the engine result".

### Task 4: Import that updates by ext_id

**Files:**
- Modify: `src/data/importSites.ts`, `src/ui/settings.ts`
- Test: `tests/data/importSites.test.ts`, `tests/ui/sites.test.ts` (the import test is there)

**Interfaces:**
- Produces:
  - Header aliases: `engine_score` and `score` map to `engine_score`; `engine_version` and `engine` map to `engine_version`.
  - `fromRecord` sets `engine_score` (a number from 0 to 100, otherwise `null`) and `engine_version` (trimmed, or `null`).
  - `planImport(existing: KnownSite[], incoming: NewSite[]): { add: NewSite[]; update: { id: string; patch: NewSite }[] }`
- Rules:
  - A match is the same `ext_id`, trimmed, ignoring case. Rows with no `ext_id` are always added.
  - Two incoming rows with the same `ext_id`: the later one wins and produces one add or one update.
  - Settings calls `svc.add(add)` when there is anything to add and `svc.update(id, patch)` for each update, then `refreshSites`.
  - Toast parts, joined with `' · '`, zero parts left out: `Imported N sites`, `N updated`, `N rows skipped`. With only updates the toast starts `Updated N sites`.
  - If any call fails: `Could not save every row. Import the file again.` (safe, because a second import updates).

- [ ] **Step 1: Write the failing tests**
  - A CSV with the header `ext_id,name,lat,lng,size_m,engine_score,engine_version` and the row `US-001:a,Mound A,1.50000,2.50000,40,67,0.8.1` parses to one site with `engine_score: 67` and `engine_version: '0.8.1'`.
  - `engine_score` of `''`, `'abc'` and `'140'` each give `null`.
  - `planImport([{ id: 'x', ext_id: 'US-001:a', ... }], [rowA, rowNew])`, where `rowA.ext_id` is `'us-001:A '`, returns `update: [{ id: 'x', patch: rowA }]` and `add: [rowNew]`.
  - `planImport([], [first, second])` with the same `ext_id` returns `add: [second]`.
  - Two incoming rows with no `ext_id` are both added.
  - Settings: importing a file whose one row matches a saved `ext_id` calls `svc.update` once, never `svc.add`, and toasts `Updated 1 site`. The existing toast test (`Imported 1 site · 1 row skipped`) still passes.
  - Settings: when `svc.update` returns an error the toast is `Could not save every row. Import the file again.`
- [ ] **Step 2:** Run `npx vitest run tests/data/importSites.test.ts tests/ui/sites.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the interfaces and rules above.
- [ ] **Step 4:** Run the tests and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Update known sites on import instead of duplicating them".

### Task 5: Scan accuracy refreshes the engine result

**Files:**
- Modify: `src/scan/evaluate.ts`, `src/ui/accuracy.ts`
- Test: `tests/scan/evaluate.test.ts`

**Interfaces:**
- Consumes: the two `KnownSite` fields (Task 1).
- Produces:
  - `SiteResult.score: number | null`: the highest `score` among candidates within the site's catch distance (the same distance `evaluate` uses), `null` when there is none or the scan failed.
  - `mountAccuracy(root, store, scan: TestScan = realScan, svc: SitesService = defaultService())`
- Rules: after each result whose status is not `'error'`, call `svc.update(r.site.id, { engine_score: r.score, engine_version: ENGINE_VERSION })`. A failed update does not stop the run. After the run ends or is cut short, call `refreshSites(store, svc)` once.

- [ ] **Step 1: Write the failing tests**
  - `runTestSet` with two candidates on the site scored 55 and 80 and one far away scored 95 yields `score: 80`.
  - With no candidate on the site it yields `score: null`; when the scan throws, `status: 'error'` and `score: null`.
  - Running the test section with a fake service calls `update` with `{ engine_score: 80, engine_version: ENGINE_VERSION }` for a caught site and `{ engine_score: null, engine_version: ENGINE_VERSION }` for a missed one, and makes no `update` call for an errored site.
  - A fake service whose `update` returns `{ error: 'offline' }` still lets the run list every site.
- [ ] **Step 2:** Run `npx vitest run tests/scan/evaluate.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the test and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Save each test site's engine result after a Scan accuracy run".

### Task 6: "Mounds on the map" from a park profile

**Files:**
- Modify: `src/sites/pages.ts`, `src/main.ts`
- Test: `tests/sites/pages.test.ts`

**Interfaces:**
- Consumes: `parkId`, `boundsOf` (Task 1).
- Produces: the window event `klidar:fitbounds` with `detail: { bounds: [west, south, east, north] }`. `main.ts` answers it with `map.fitBounds([[west, south], [east, north]], { padding: 60, maxZoom: 17 })`.
- Behaviour: on a profile, the park's mounds are the known sites whose `ext_id` contains `':'` and whose `parkId` equals the profile's `id` (compare in upper case). When signed in and there is at least one, the "On the map" section gains an `outline cap` button `Mounds on the map` and a hint `N mound pins from your known sites.` (`1 mound pin` for one). A tap sends `klidar:fitbounds` and sets the page to the map. If the profile has no town marker the section is still made for this button.

- [ ] **Step 1: Write the failing tests**
  - Signed in with known sites `US-001:a` and `US-001:b` at made-up points, the US-001 profile shows `Mounds on the map` and `2 mound pins from your known sites.`; a tap is heard as `klidar:fitbounds` with the bounds of the two points, and `page` becomes `{ name: 'map' }`.
  - A known site with `ext_id: 'US-001'` (the park row) and one with `US-002:a` do not count for the US-001 profile: no button.
  - Signed out (`account: null`): no button.
  - The existing "Show on map" test still passes.
- [ ] **Step 2:** Run `npx vitest run tests/sites/pages.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the test and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Jump from a park profile to its mound pins".

### Task 7: Docs, checks and the PR

**Files:**
- Create: `docs/mound-list.md`
- Modify: `docs/ROADMAP.md`

- [ ] **Step 1:** Write `docs/mound-list.md`: what the mound file is, that it is never committed, and its header, exactly:

```
ext_id,name,kind,lat,lng,size_m,town,state,culture,period,source,source_url,is_test,engine_score,engine_version,notes
```

  with one line per column: `ext_id` is `US-nnn:<suffix>` for a profiled park, any other unique id otherwise; `lat` and `lng` have 5 decimals; `size_m` is the longest dimension in metres; `engine_score` is empty when the engine missed the mound and `engine_version` is always filled; `notes` says "placed by eye" when the pin was not taken from a scan. Use made-up values in the one example row.
- [ ] **Step 2:** Add a "Mound pins with 3D" entry to `docs/ROADMAP.md` in the style of the later entries.
- [ ] **Step 3:** Run `npm test`, `npx tsc --noEmit` and `npm run build`. Expected: all pass.
- [ ] **Step 4:** Push, check that the Vercel preview built, and look at the known-site sheet and the 3D page at 390 x 844 at 2x.
- [ ] **Step 5:** Open the PR "Mound pins with 3D" with the spec link and the three counts from Task 1 Step 1 (counts only, no names or coordinates). Do not merge.

### Task 8: The mound list and the check on the phone (Colin, with Claude in the chat app)

Not for Claude Code. It starts once Colin has merged the PR.

- [ ] Update the Mac connector: `cd ~/KLIDAR && git pull && npm ci && npm run mcp:build`, then restart Claude Desktop, so the test scans run on the current engine.
- [ ] In the chat app, ask Claude to make the mound file for the 24 parks in the spec, in the format of `docs/mound-list.md`, saved under `~/Documents/KLIDAR Reports`.
- [ ] In the app: Settings, import the file. Expected: a toast with the number imported, and a pin on each mound.
- [ ] Tap a pin, then 3D. Expected: the cloud opens centred on the mound, and the info line names a box larger than 150 m for a large mound.
- [ ] Import the same file again. Expected: `Updated N sites`, and no second set of pins.
- [ ] Open a park profile and tap "Mounds on the map". Expected: the map fits that park's pins.
