# Open your own point cloud (COPC) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pick a COPC file (`.copc.laz`) on the phone or desktop and see it in the existing 3D point-cloud page, with an outline and "Fly to file" on the map.

**Architecture:** A COPC reader (header, hierarchy, chunk decode) reads only the nodes that touch the 150 m box, by byte ranges from a `File`, inside the existing point-cloud worker. Coordinates come from the file's WKT through proj4. The result is the existing `PointSet`, so the 3D page, colours, slice and exploded tools are reused. The `File` object stays in a module variable; the store holds only serializable metadata.

**Tech Stack:** TypeScript, Vite, Vitest + jsdom, laz-perf 0.0.7 (`ChunkDecoder`), proj4 2.x, MapLibre GL, plain DOM through `el()`.

**Spec:** `docs/superpowers/specs/2026-12-15-own-point-cloud-design.md`

## Global Constraints

- Privacy: the file, its outline and its position are never uploaded, stored or sent anywhere. Read in place with `File.slice`. Real data is never committed; tests use a synthetic COPC file built in the test.
- Box 150 m (`BOX_M` in `src/pointcloud/read.ts`), at most 600,000 points (`MAX_POINTS`), thinned with `keepEvery` from `src/pointcloud/ept.ts`.
- Do not change the 3DEP path (`readPointsInBox`, `datasetsAt`, the `{ lat, lng, datasets }` worker message) or scan scoring.
- Heavy work runs in the point-cloud worker (`src/pointcloud/worker.ts`). Services never throw: `{ data } | { error }`.
- Tests first, watched failing. `npm test` green and `npx tsc --noEmit` clean before every commit. Check UI at 390 x 844, 2x.
- No emojis. Commits: author `Colin Kline <colin.ikline@gmail.com>` (use `git -c user.name=... -c user.email=...`), trailers `Co-Authored-By: Claude <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_017645LXi4z9CjdaTkoPtu9U`. One PR for this milestone; do not merge until Colin says so.
- Style: Gunmetal theme, chamfered panels, accent fill only for the one primary action, outline buttons otherwise, Geist Mono for numbers.

## Review Focus

- A COPC file that does not cover the spot: "This file does not cover this spot." with a Fly to file button, no crash (Task 3, Task 7).
- A file that is not COPC (plain LAS/LAZ, truncated, random bytes): a plain message naming the limit (Task 1, Task 4).
- A missing, geographic or unparseable coordinate system: refused, never a guessed position (Task 2, Task 4).
- A US-foot file: positions and heights come out in metres (Task 2, Task 3).
- One node that cannot be read: the view still loads from the rest (Task 3). A cancelled file picker changes nothing (Task 7).

---

### Task 1: COPC header and hierarchy

**Files:**
- Create: `src/pointcloud/copc.ts`, `tests/pointcloud/fakeCopc.ts` (test helper), `tests/pointcloud/copc.test.ts`

**Interfaces:**
- Produces, in `copc.ts`:
  - `interface ByteSource { size: number; read(start: number, end: number): Promise<Uint8Array> }` (end exclusive)
  - `fileSource(f: Blob): ByteSource` using `f.slice(start, end).arrayBuffer()`
  - `class CopcError extends Error { code: 'not-copc' | 'unreadable' }`
  - `interface CopcFile { format: number; recordLength: number; scale: [number, number, number]; offset: [number, number, number]; min: [number, number, number]; max: [number, number, number]; pointCount: number; center: [number, number, number]; halfSize: number; rootHierarchy: { offset: number; size: number }; wkt: string | null }`
  - `readCopc(src: ByteSource): Promise<CopcFile>` (throws `CopcError`)
  - `interface CopcNode { key: string; offset: number; size: number; count: number }`
  - `collectCopcNodes(src: ByteSource, file: CopcFile, box: { minX: number; minY: number; maxX: number; maxY: number }): Promise<CopcNode[]>` (file units)
- Test helper `fakeCopc.ts` produces `buildCopc(opts: { nodes: { key: string; points: [x: number, y: number, z: number, cls: number][] }[]; wkt?: string | null; scale?: number; center?: [number, number, number]; halfSize?: number; format?: number }): { bytes: Uint8Array; src: ByteSource }`. It writes a LAS 1.4 header (375 bytes, point format 6 or 7), a `copc` info VLR first, an optional `LASF_Projection` record 2112 VLR holding the WKT, one hierarchy page (32-byte entries: depth, x, y, z int32; offset u64; byte size int32; point count int32; support a second page via a count of -1), and node "chunks" that are the raw point records (the fake decoder in Task 3 reads them as-is).

- [ ] **Step 1: Write failing tests** in `copc.test.ts`:
  - `reads the header fields, the COPC cube and the WKT`: assert `format`, `scale`, `offset`, `pointCount`, `center`, `halfSize`, `wkt`.
  - `a file without the copc VLR is not-copc` and `bytes that are not LAS are not-copc` (both `CopcError` with `code: 'not-copc'`); `a truncated file is unreadable`.
  - `collects only the nodes that touch the box`: root node plus four depth-1 nodes, box inside one of them; expect the root and that one only, with `count`, `offset`, `size`.
  - `follows a child hierarchy page` (entry count -1), and `skips nodes with zero points`.
- [ ] **Step 2: Run** `npx vitest run tests/pointcloud/copc.test.ts`; expect FAIL (module missing).
- [ ] **Step 3: Implement** the interfaces above. LAS 1.4 header fields: point format byte at 104 (mask 0x3f), record length u16 at 105, scale at 131, offset at 155, max/min x,y,z at 179..250 in the order maxX, minX, maxY, minY, maxZ, minZ, legacy count u32 at 107, 64-bit count u64 at 247. The `copc` VLR follows the header at byte 375 (VLR header 54 bytes: user id 16, record id u16, length u16, description 32); its 160-byte body starts with centre x, y, z (f64), halfsize (f64), spacing (f64), root hierarchy offset (u64) and size (u64). Find the WKT in later VLRs (user id `LASF_Projection`, record id 2112 or 2111, trim trailing NUL). A node's cube is `center ± halfSize`, split by `2^depth` per axis; overlap tests use x and y only.
- [ ] **Step 4: Run** the test file; expect PASS.
- [ ] **Step 5: Commit** `Read the COPC header and hierarchy`.

### Task 2: Coordinate system from WKT

**Files:**
- Create: `src/pointcloud/crs.ts`, `tests/pointcloud/crs.test.ts`

**Interfaces:**
- Produces: `interface Crs { toLngLat(x: number, y: number): [number, number]; fromLngLat(lng: number, lat: number): [number, number]; unitM: number }` and `crsFromWkt(wkt: string | null, sample: [number, number]): Crs | null`. `sample` is a point in file units (the header centre) used to check the result is sane.

- [ ] **Step 1: Write failing tests**:
  - `UTM zone 15 in metres` (WGS 84 / UTM 15N WKT, sample near Tulsa): `unitM` is 1, `fromLngLat` then `toLngLat` returns the input within 1e-6 degrees.
  - `Oklahoma North State Plane in US feet` (NAD83 / Oklahoma North (ftUS) WKT1, Lambert conformal conic, `UNIT["US survey foot",0.3048006096012192]`): `unitM` is 0.3048006 (6 dp), round trip within 1e-6 degrees, and two points 1000 ft apart in x are 304.8006 m apart after `toLngLat` and a metre distance.
  - `null, empty, garbage and geographic WKT return null`, and `a projected result outside lng -180..180 or lat -90..90 returns null`.
- [ ] **Step 2: Run** `npx vitest run tests/pointcloud/crs.test.ts`; expect FAIL.
- [ ] **Step 3: Implement** with `proj4(wkt, 'EPSG:4326')` inside try/catch; take `unitM` from the parsed projection's `to_meter` (default 1); refuse `longlat` projections. The CRS in the WKT is used as given; no list of supported zones.
- [ ] **Step 4: Run** the test file; expect PASS.
- [ ] **Step 5: Commit** `Read a file's coordinate system from its WKT`.

### Task 3: Read the points in a box

**Files:**
- Create: `src/pointcloud/copcRead.ts`, `tests/pointcloud/copcRead.test.ts`
- Modify: `src/pointcloud/types.ts` (add optional `stats?: { densityPerM2: number; groundShare: number }` to `PointSet`)

**Interfaces:**
- Consumes: `ByteSource`, `CopcFile`, `collectCopcNodes` (Task 1); `Crs` (Task 2); `readRecord`, `LasHeader`, `keepEvery` from `ept.ts`; `BOX_M`, `MAX_POINTS`, `FetchError` from `read.ts`.
- Produces: `interface CopcLaz { HEAPU8: Uint8Array; _malloc(n: number): number; _free(p: number): void; ChunkDecoder: new () => { open(format: number, length: number, p: number): void; getPoint(p: number): void; delete(): void } }` and `readCopcPointsInBox(src: ByteSource, file: CopcFile, crs: Crs, lat: number, lng: number, lp: CopcLaz, opts?: { sizeM?: number; cap?: number; retryMs?: number; onProgress?: (done: number, total: number) => void }): Promise<PointSet>`. Positions are metres east and north of the spot; heights in metres; `dataset` and `year` left as `''` and `0` for the caller. `stats.densityPerM2` is the unthinned count in the box divided by `sizeM * sizeM`; `groundShare` is the share of class 2.

- [ ] **Step 1: Write failing tests** (fake `ChunkDecoder` that returns the raw records `buildCopc` wrote, as `fakeLaz` does in `tests/pointcloud/read.test.ts`):
  - `returns points inside the box in metres around the spot`, ignoring points outside it.
  - `a US-foot file comes out in metres, heights too`.
  - `thins to the cap, and density counts the points before thinning`.
  - `reports groundShare from class 2`.
  - `a node that cannot be read is retried once, then left out`; `all nodes failing throws`.
  - `no node in the box gives an empty set` (`n` is 0).
  - `progress counts nodes`.
- [ ] **Step 2: Run** `npx vitest run tests/pointcloud/copcRead.test.ts`; expect FAIL.
- [ ] **Step 3: Implement** `readCopcPointsInBox`: box centre from `crs.fromLngLat(lng, lat)`, half side `sizeM / 2 / crs.unitM` in file units; read nodes six at a time like `readPointsInBox`; decode each node with one `ChunkDecoder` (`open(file.format, file.recordLength, ptr)` then `getPoint` per point from the node's count) and `readRecord` with a `LasHeader` built from the `CopcFile`; multiply offsets and z by `crs.unitM`. Reuse the EPT reader's end-of-read statistics code by extracting its `toPointSet` helper only if that leaves the 3DEP tests untouched; otherwise write the same logic here.
- [ ] **Step 4: Run** the new file and `tests/pointcloud/read.test.ts`; expect PASS.
- [ ] **Step 5: Commit** `Read COPC points in a box`.

### Task 4: Inspect a picked file

**Files:**
- Create: `src/pointcloud/ownFile.ts`, `tests/pointcloud/ownFile.test.ts`

**Interfaces:**
- Consumes: `readCopc`, `CopcError`, `ByteSource` (Task 1); `crsFromWkt` (Task 2).
- Produces: `interface OwnCloud { name: string; bounds: [number, number, number, number]; points: number; wkt: string }` (bounds are west, south, east, north in degrees); `type OwnError = 'not-copc' | 'unknown-crs' | 'unreadable'`; `inspectOwnFile(src: ByteSource, name: string): Promise<{ data: OwnCloud } | { error: OwnError }>`; `setOwnFile(f: File | null): void`; `getOwnFile(): File | null`.

- [ ] **Step 1: Write failing tests**: `a good file gives its name, lng/lat bounds, point count and WKT`; `plain bytes give not-copc`; `a file with no WKT, or a geographic one, gives unknown-crs`; `a truncated file gives unreadable`; `setOwnFile and getOwnFile hold the file`.
- [ ] **Step 2: Run** `npx vitest run tests/pointcloud/ownFile.test.ts`; expect FAIL.
- [ ] **Step 3: Implement.** Bounds come from the four header corners through `crs.toLngLat`, taking the min and max.
- [ ] **Step 4: Run** the file; expect PASS.
- [ ] **Step 5: Commit** `Inspect a picked point cloud file`.

### Task 5: Worker and client

**Files:**
- Modify: `src/pointcloud/worker.ts`, `src/pointcloud/client.ts`
- Test: `tests/pointcloud/client.test.ts` (add cases; leave the existing ones unchanged)

**Interfaces:**
- Consumes: `fileSource`, `readCopc` (Task 1); `crsFromWkt` (Task 2); `readCopcPointsInBox` (Task 3); `OwnCloud` (Task 4).
- Produces: worker message `OwnPointsIn = { kind: 'file'; file: File; wkt: string; name: string; lat: number; lng: number }` (the existing `PointsIn` stays as is; the worker tells them apart by `'kind' in e.data`) answered with the same `PointsOut`; `loadOwnPoints(file: File, own: OwnCloud, lat: number, lng: number, onProgress: (done: number, total: number) => void, deps?: { worker?: () => Worker }): Promise<PointResult>`. An empty result (`n` under 1) is `{ error: 'no-data' }`; the result's `dataset` is the file name.

- [ ] **Step 1: Write failing tests** with a fake worker as in the existing client tests: `loadOwnPoints posts the file, wkt and spot and relays progress and the result`; `an empty result is no-data`; `a worker error is unavailable`; `the worker is terminated after a result`.
- [ ] **Step 2: Run** `npx vitest run tests/pointcloud/client.test.ts`; expect the new tests FAIL.
- [ ] **Step 3: Implement** both. In the worker, create laz-perf as for 3DEP, read the header again from the `File`, build the `Crs` from the message's `wkt`, call `readCopcPointsInBox`, post `PointsOut`; any `FetchError` is `offline`, anything else `unavailable`.
- [ ] **Step 4: Run** the client tests; expect PASS (old and new).
- [ ] **Step 5: Commit** `Read a picked point cloud in the worker`.

### Task 6: State and the map outline

**Files:**
- Modify: `src/state/store.ts` (add `ownCloud: OwnCloud | null`, initial `null`), `src/main.ts` (mount the layer next to `mountContextLayers`)
- Create: `src/map/ownCloudLayer.ts`, `tests/map/ownCloudLayer.test.ts`

**Interfaces:**
- Consumes: `OwnCloud` (Task 4).
- Produces: `mountOwnCloudLayer(map: maplibregl.Map, store: Store<AppState>): void` drawing a dashed hairline box (`#D9E8FF`, 1 px, dasharray `[3, 2]`, as `computedLayer.ts` does for the pinned area) from `ownCloud.bounds`, removed when `ownCloud` is null or replaced.

- [ ] **Step 1: Write failing tests** (a fake map as in `tests/map/contextLayers.test.ts`): `no outline until a file is chosen`; `choosing a file adds one outline at its bounds`; `a second file replaces it`; `removing the file removes it`.
- [ ] **Step 2: Run** `npx vitest run tests/map/ownCloudLayer.test.ts`; expect FAIL.
- [ ] **Step 3: Implement** with `whenStyleReady`, matching the existing outline code.
- [ ] **Step 4: Run** the file and `tests/state/store.test.ts`; expect PASS.
- [ ] **Step 5: Commit** `Draw the outline of a loaded point cloud`.

### Task 7: Choose a file, switch source, density line

**Files:**
- Create: `src/ui/ownCloudRow.ts`
- Modify: `src/ui/layersSheet.ts` (new "My point cloud" section below the context rows), `src/pointcloud/page.ts` (source switch, Choose a file, info line, note), `src/pointcloud/types.ts` if `PointError` needs no change, `src/styles/` for any new class
- Test: `tests/ui/ownCloudRow.test.ts`, `tests/pointcloud/page.test.ts` (add cases)

**Interfaces:**
- Consumes: `inspectOwnFile`, `fileSource`, `setOwnFile`, `getOwnFile`, `OwnCloud`, `OwnError` (Tasks 1 and 4); `loadOwnPoints` (Task 5); store `ownCloud` (Task 6).
- Produces: `adoptOwnFile(store: Store<AppState>, file: File | null): Promise<OwnError | null>` in `ownFile.ts` (null file is a cancelled picker and changes nothing; success calls `setOwnFile` and sets `ownCloud`; failure changes nothing); `removeOwnFile(store): void`; `ownCloudRow(store: Store<AppState>): { node: HTMLElement; update(s: AppState): void }` with a hidden `<input type="file" accept=".laz">` behind a "Choose a file" button, the file name and point count, "Fly to file" (dispatches `klidar:flyto` with the bounds centre, zoom 15) and "Remove". `PointsDeps` gains optional `loadOwn(lat, lng, onProgress): Promise<PointResult>`; the default uses `getOwnFile()` and `store.get().ownCloud`.
- Copy (exact): not-copc: "This is not a COPC file. Plain LAS and LAZ files come in a later version."; unknown-crs: "KLIDAR cannot read this file's coordinate system."; unreadable: "Could not read this file."; not covered: "This file does not cover this spot."; note on the 3D page for the file source: "Your own file. It stays on this device."; info line: "`{n}` points · `{name}` · `{density}` points/m2 · `{ground}`% ground · 150 m box".

- [ ] **Step 1: Write failing tests**:
  - Row: `shows Choose a file with no file`; `picking a file adopts it and shows its name and point count`; `a cancelled picker changes nothing`; `each error shows its exact message and keeps the old file`; `Fly to file sends klidar:flyto`; `Remove clears the file and the row`.
  - Page: `with no file the page shows no source switch`; `with a file covering the spot the page opens on My file and calls loadOwn`; `with a file elsewhere it opens on 3DEP`; `switching to 3DEP loads 3DEP and back reloads the file`; `a file that does not cover the spot shows the not-covered message and a Fly to file button`; `the info line shows density and ground share`; `the 3DEP note is unchanged`; `Choose a file on the page adopts the file and switches to it`.
- [ ] **Step 2: Run** `npx vitest run tests/ui/ownCloudRow.test.ts tests/pointcloud/page.test.ts`; expect the new tests FAIL.
- [ ] **Step 3: Implement.** The source segment uses `segment` from `src/ui/sheet.ts` with values `'3dep' | 'file'` and shows only when `ownCloud` is set. Default source: `'file'` when the spot is inside `ownCloud.bounds`, else `'3dep'`. Re-run the load on a switch, ignoring a stale result with the existing `closed` guard pattern. Outline button style for secondary actions; no accent fill.
- [ ] **Step 4: Run** the two files, then `npm test` and `npx tsc --noEmit`; expect PASS and clean.
- [ ] **Step 5: Commit** `Choose a point cloud file and view it in 3D`.

### Task 8: Check in a browser, document, open the PR

**Files:**
- Modify: `docs/ROADMAP.md` (a short "Own point cloud" section: what shipped, COPC only, not saved between visits, plain LAS/LAZ is milestone 2)

- [ ] **Step 1: Build and check at 390 x 844, 2x** with `npm run build` then `npx vite preview`: the Layers row, the 3D page source switch, the error states and the dashed outline. Take screenshots.
- [ ] **Step 2: Check against real data** in desktop Chromium with Playwright `setInputFiles` on `/tmp/claude-0/s/364692942678/scratchpad/quirigua/quirigua_museo_lidar_pointcloud.copc.laz` (not committed): the outline lands near 15.2705 N, -89.0399 W; Fly to file, then 3D at the file's centre; confirm the page shows points, the info line reports a density near 233 points/m2 and a ground share near 9%, and the page never requests anything outside the app's own origin for the file (watch network requests).
- [ ] **Step 3: Run** `npm test`, `npx tsc --noEmit`, `npm run build`; expect all green.
- [ ] **Step 4: Commit** the roadmap, push the branch, open a draft PR with a short body (what, how it was checked, limits), subscribe to its activity. Do not merge.
