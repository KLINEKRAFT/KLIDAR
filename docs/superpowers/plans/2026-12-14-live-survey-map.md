# Live Survey Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A page on Colin's Mac, opened with `open_live_view`, that shows a running scan or bulk survey filling in tile by tile, live, with no "check".

**Architecture:** The MCP connector gains a small `node:http` server bound to `127.0.0.1`, started on first use. It serves one self-contained page, a Server-Sent Events feed and tile hillshade PNGs. The feed comes from a new tile hook on `JobManager`. Positions are projected on the server into 0..1 page units, so the page never holds latitude or longitude.

**Tech Stack:** TypeScript 5.9, Node 20 (`node:http`, `node:crypto`), the existing `mcp/png.ts` encoder, zod, Vitest 3 with jsdom.

**Spec:** `docs/superpowers/specs/2026-12-14-live-survey-map-design.md`. Mockup: the "KLIDAR survey progress options" design canvas, artboard 1.

## Global Constraints

- Nothing leaves the Mac. The server listens on `127.0.0.1` only. Every request carries the token. The page loads nothing from the internet (no Google Fonts; use `Geist, -apple-system, "Helvetica Neue", Arial, sans-serif` and `"Geist Mono", ui-monospace, Menlo, monospace`).
- The page never receives latitude or longitude, only projected 0..1 positions.
- The server starts lazily, on the first `open_live_view`, never at connector start.
- No new runtime dependency.
- stdout is the MCP channel: log only with `console.error`.
- Gunmetal colours: bg `#0B0F14`, text `#E6ECF3`, dim `#93A1B3`, line `rgba(214,226,240,0.13)`, accent `#D9E8FF`, candidate `#FFDC78`, unread `#FF8C3C`.
- Strong candidate = score >= 60.
- All motion off under `prefers-reduced-motion: reduce`.
- No emojis.
- Tests first. Run `npm test` and `npx tsc --noEmit` clean before each commit.
- Commits: `git commit --author="Colin Kline <colin.ikline@gmail.com>" -m "<msg>" -m "Co-Authored-By: Claude <noreply@anthropic.com>"`.
- Work on branch `claude/live-survey-map`. Open one PR. Merge only when Colin says so.
- Per the spec, the page has Pause and Resume. Pause calls the existing cancel, which keeps finds. Resume calls the existing resume. There is no separate Stop button, because cancel already is a stop that can be resumed.

## Review Focus

1. **The connector restarts mid-survey** (Claude Desktop quit and reopened). An open page shows "Connector stopped. Finds so far are kept.", retries every 10 s, then rebuilds from a fresh snapshot. Test: Task 5 (page reconnect).
2. **Tiles with no saved hillshade** (no lidar, or done before overviews existed). They draw as the no-lidar outline, never a broken image, and the tile route answers 404. Tests: Task 3 (snapshot) and Task 4 (tile route).
3. **Requests that are not from Colin's page**: no token, wrong token, a `Host` header that is not `127.0.0.1:<port>` (DNS rebinding), or a POST from another `Origin`. All get 403. Test: Task 4.
4. **Two tabs on the same survey, then one closed.** Both get events. Closing one unsubscribes it, so the hub's client count drops. Test: Task 3 (hub).
5. **The largest survey the importer allows (5,000 tiles).** The snapshot builds in under 500 ms and the page draws without per-tile network requests until a tile is done. Tests: Task 2 (timing) and Task 5 (`<image>` only on done tiles).

---

### Task 1: Tile hook on JobManager

**Files:**
- Modify: `mcp/jobs.ts`
- Test: `tests/mcp/jobs.test.ts` (add a `describe('tile events')`)

**Interfaces:**
- Produces:
  - `export type TileEvent = { kind: 'start'; job: string; idx: number } | { kind: 'finish'; job: string; idx: number; result: 'done' | 'no-lidar' | 'unread'; candidates: JobCandidate[] }`
  - `JobManager.onTile(fn: (e: TileEvent) => void): void`
  - `JobManager.inFlight(id: string): number[]`: the tile indexes being scanned now, ascending.

- [ ] **Step 1: Write the failing tests**
  - `emits start then finish for each tile`: use a runner that resolves on demand. Assert the event order for a 1-tile job is `[{kind:'start',job:id,idx:0}, {kind:'finish',job:id,idx:0,result:'done',candidates:[...one candidate with tile:0]}]`.
  - `reports no-lidar and unread`: runner returns `{error:'no-tiles'}` for one job, then `{error:'boom'}` with `retries:0` for another. Expect `result:'no-lidar'` and `result:'unread'`, each with `candidates: []`.
  - `inFlight lists tiles being scanned`: start a job with `concurrency: 2` and a held runner. `inFlight(id)` equals `[0,1]` while held and `[]` after release and `idle`.
  - `a throwing listener does not stop the scan`: a listener throws, and the job still reaches state `done`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/jobs.test.ts`. Expected: FAIL, `onTile is not a function`.
- [ ] **Step 3: Implement**
  - Add a `tileListeners` array and a per-job `Set<number>` for in-flight tiles.
  - In `scanOne`: add to in-flight and emit `start` before the first runner attempt. Remove and emit `finish` after the outcome is recorded and saved.
  - The `finish` event carries only the candidates kept inside the area: the `inside` list mapped as stored.
  - Do not emit `finish` when the tile was abandoned by a stop (the existing early `return`), but do remove it from in-flight.
  - Wrap each listener call in try/catch and log failures with `console.error`.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `npx tsc --noEmit`. Expected: PASS, with the existing jobs and surveys tests unchanged.
- [ ] **Step 5:** Commit: "Report tile start and finish from scan jobs".

### Task 2: Snapshot and projection

**Files:**
- Create: `mcp/live/snapshot.ts`
- Test: `tests/mcp/liveSnapshot.test.ts`

**Interfaces:**
- Consumes: `JobManager.get`, `candidates`, `inFlight`, `overview`, `pace`, `list`; `tilesOf`; `SurveyManager.get`, `list`, `owner`, `status`, `counts` (all exist).
- Produces:
  - `export type LiveTarget = { kind: 'survey' | 'job'; id: string }`
  - `export type TileState = 'waiting' | 'scanning' | 'done' | 'no-lidar' | 'unread'`
  - `export interface LiveTile { area: number; idx: number; x: number; y: number; w: number; h: number; state: TileState }`
  - `export interface LiveCandidate { area: number; tile: number; x: number; y: number; score: number; diameter_m: number; height_m: number; alt: string }`
  - `export interface LiveArea { name: string; tiles: number; read: number; state: 'waiting' | 'running' | 'done' | 'stopped' | 'failed' | 'no-lidar' }`
  - `export interface LiveProgress { state: 'running' | 'done' | 'cancelled'; done: number; total: number; perMin: number | null; minLeft: number | null; candidates: number; strong: number; areas: LiveArea[] }`
  - `export interface LiveSnapshot { id: string; name: string; aspect: number; tiles: LiveTile[]; candidates: LiveCandidate[]; progress: LiveProgress }`
  - `export interface Projection { aspect: number; at(lng: number, lat: number): { x: number; y: number } }`. `x` runs 0..1 west to east. `y` runs 0..aspect north to south. Longitude is scaled by cos(mid latitude), with a 2% margin.
  - `export function resolveTarget(id: string | undefined, jobs: JobManager, surveys: SurveyManager): LiveTarget | null`. With an id: a survey with that id, else a job. Without one: the running survey, else the running job that no survey owns, else the newest survey or job. Archived ones are never picked.
  - `export function projectionFor(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): Projection`. It fits the union of every area's box; for a job, its `area`.
  - `export function areaOf(t: LiveTarget, jobId: string, surveys: SurveyManager): number`. 0 for a job target; the area index for a survey; -1 if not part of it.
  - `export function buildProgress(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): LiveProgress`
  - `export function buildSnapshot(t: LiveTarget, jobs: JobManager, surveys: SurveyManager): LiveSnapshot | null`
- Rules:
  - A survey area that has not started yet still lists its tiles (from `tilesOf({ area: box, ring })`) as `waiting`.
  - Tile state for a started area's job: in `inFlight` → `scanning`; in `failed` → `unread`; in `done` with a saved overview → `done`; in `done` without one → `no-lidar`; otherwise `waiting`.
  - For a survey, `perMin` is the sum of `pace(id).perMin` over its running jobs. `minLeft` = ceil((total − done) / perMin). Both are null when nothing has a pace yet.

- [ ] **Step 1: Write the failing tests**, with a fake runner and a temp dir as in `tests/mcp/surveyTools.test.ts`:
  - `projects a box to 0..1 with the right aspect`: box west -95, east -94, south 35, north 35.5. Expect `aspect` within 1% of `0.5 / cos(35.25°) ≈ 0.612`. Expect every corner's `x` in [0, 1] and `y` in [0, aspect]. Assert `at(-95, 35.5).x < at(-94, 35.5).x` (west is left) and `at(-95, 35.5).y < at(-95, 35).y` (north is up).
  - `snapshot of a finished job has every tile done or no-lidar and no lat or lng anywhere`: `JSON.stringify(snap)` matches neither `/"lat"/` nor `/"lng"/`. A tile whose runner returned `no-tiles` has state `no-lidar`.
  - `a waiting survey area lists its tiles as waiting`: use a survey with `areasAtOnce: 1`, two areas, and the first held.
  - `progress counts strong candidates at 60 and above`: runner candidates scored 59, 60 and 80 give `candidates: 3, strong: 2`.
  - `resolveTarget prefers the running survey, then a running lone job, then the newest`.
  - `builds a 5,000-tile snapshot in under 500 ms`: a survey with 5,000 waiting tiles across areas, built through the importer limits, timed with `performance.now()`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/liveSnapshot.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the interfaces above in `mcp/live/snapshot.ts`.
- [ ] **Step 4:** Run the same command and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Build live survey snapshots with projected positions".

### Task 3: Live hub (events to subscribers)

**Files:**
- Create: `mcp/live/hub.ts`
- Test: `tests/mcp/liveHub.test.ts`

**Interfaces:**
- Consumes: `TileEvent`, `JobManager.onTile`, `JobManager.onStop` (Task 1); `buildSnapshot`, `buildProgress`, `projectionFor`, `areaOf`, `LiveTarget`, `LiveCandidate`, `TileState` (Task 2).
- Produces:
  - `export type LiveEvent = { type: 'snapshot'; data: LiveSnapshot } | { type: 'tile'; data: { area: number; idx: number; state: TileState; candidates: LiveCandidate[] } } | { type: 'progress'; data: LiveProgress }`
  - `export class LiveHub { constructor(jobs: JobManager, surveys: SurveyManager); subscribe(t: LiveTarget, send: (e: LiveEvent) => void): () => void; clients(): number }`
- Rules:
  - `subscribe` sends a `snapshot` at once.
  - On a `start` event for a job that a subscriber has not seen in its last snapshot (a survey area just began), send that subscriber a fresh `snapshot` instead of a `tile` event.
  - Otherwise, `start` sends `tile` with state `scanning`. `finish` sends `tile` with state `done`, `no-lidar` or `unread`, then `progress`.
  - Candidates in `finish` are projected with the target's projection.
  - Job stop sends `progress`.
  - The hub registers its listeners once, in the constructor.

- [ ] **Step 1: Write the failing tests**
  - `sends a snapshot on subscribe`.
  - `sends scanning, then done and progress, for a tile`: held runner; collect events; assert the types in order `snapshot, tile(scanning), tile(done), progress`.
  - `a newly started survey area brings a fresh snapshot`.
  - `two subscribers both get events; unsubscribing one stops its events and clients() drops from 2 to 1`.
  - `events for another survey are not sent`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/liveHub.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `LiveHub` per the interfaces.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Stream live survey events to subscribers".

### Task 4: Local server and tile images

**Files:**
- Create: `mcp/live/tileImage.ts`, `mcp/live/server.ts`
- Test: `tests/mcp/liveServer.test.ts`

**Interfaces:**
- Consumes: `LiveHub`, `resolveTarget`, `buildSnapshot`, `LiveTarget`; `JobManager.overview`, `cancel`, `resume`; `SurveyManager.cancel`, `resume`; `raster`, `pasteGray`, `encodePng`; `livePage` (Task 5; until then, serve a placeholder string through a `page` dep).
- Produces:
  - `export function tilePng(jobs: JobManager, jobId: string, idx: number): Uint8Array | null`. Gray overview to a grey RGB PNG, cached in memory (keep at most 2,000 entries, dropping the oldest). Null when there is no overview.
  - `export interface LiveServer { port: number; token: string; url(t: LiveTarget): string; close(): Promise<void> }`
  - `export async function startLiveServer(deps: { jobs: JobManager; surveys: SurveyManager; hub: LiveHub; page: (o: { id: string; token: string; name: string }) => string; token?: string }): Promise<LiveServer>`
- Routes (all need `?t=<token>`):
  - `GET /live/<id>`: the page.
  - `GET /live/<id>/events`: SSE. `content-type: text/event-stream`. Each event is written as `event: <type>\ndata: <json>\n\n`. A `: ping` comment every 15 s. Unsubscribe on close.
  - `GET /live/<id>/tile/<area>/<idx>.png`: `image/png`, `cache-control: private, max-age=86400`.
  - `POST /live/<id>/pause` and `POST /live/<id>/resume`: call cancel or resume on the survey or job, and answer `{ ok: true }` or `{ error }`.
- Rules:
  - Listen on `127.0.0.1`, port 0.
  - The token is 32 random bytes in hex from `node:crypto`, compared with `timingSafeEqual`.
  - 403 unless `Host` is exactly `127.0.0.1:<port>`.
  - 403 on POST unless `Origin` is exactly `http://127.0.0.1:<port>`.
  - 404 for an unknown id, an area the target does not have, or a tile with no image.
  - Send `x-content-type-options: nosniff` on every response. Send this CSP on the page: `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'`.
  - `url(t)` returns `http://127.0.0.1:<port>/live/<id>?t=<token>`.

- [ ] **Step 1: Write the failing tests** (start on port 0; use `fetch`):
  - `is bound to 127.0.0.1`: `server.address()` is that address. Expose it via `LiveServer` for the test, or assert by connecting.
  - `refuses a missing or wrong token with 403`.
  - `refuses a wrong Host header with 403`: use `http.request` with `headers: { host: 'evil.test' }`.
  - `refuses a POST from another Origin with 403`.
  - `serves the page for a known survey and 404 for an unknown one`.
  - `streams a snapshot event first`: read the first chunk of `/events` and expect it to start with `event: snapshot`.
  - `serves a done tile as PNG and answers 404 for a no-lidar tile`: check the PNG signature bytes `89 50 4E 47`.
  - `pause stops a running survey and resume restarts it`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/liveServer.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `tilePng` and `startLiveServer`.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Serve the live survey view on this Mac only".

### Task 5: The page

**Files:**
- Create: `mcp/live/page.ts`
- Test: `tests/mcp/livePage.test.ts` (jsdom)

**Interfaces:**
- Consumes: the `LiveEvent` shapes (Task 3) and the routes (Task 4).
- Produces: `export function livePage(o: { id: string; token: string; name: string }): string`. One HTML document with inline CSS and script, and no external URLs.
- Look and motion: copy from the mockup (artboard 1), minus the sweep line and the demo speed switch.
  - Two drifting contour layers in a background SVG (38 s and 52 s, alternate).
  - Header: KLIDAR, name, state, and a Pause or Resume button.
  - The percent at 128 px Geist Mono 300, with "N of M tiles · X min left" below it.
  - Three figures: candidates, score 60+, tiles per minute.
  - A hairline bar.
  - The map as one `<svg viewBox="0 0 1000 {1000*aspect}">` with one `<g id="t-{area}-{idx}">` per tile:
    - `waiting`: a 2-unit dot at the centre.
    - `scanning`: an accent outline with the `breathe` class and a moving 1-unit line (the `scanline` class).
    - `done`: an `<image href="tile/{area}/{idx}.png?t=…">` that lands with the `land` class (scale .4 to 1, 0.7 s).
    - `no-lidar`: a faint outline.
    - `unread`: an orange outline.
  - Candidates are `<circle>`s: radius 0.34 of the tile width, or 0.62 when strong; class `pop`; strong ones also get `ping`.
  - Below the map: areas with hairline bars, the best three, and the legend, including "Gaps are lakes and towns that were skipped."
  - `@media (prefers-reduced-motion: reduce)` turns every animation off.
- Behaviour:
  - Open `EventSource('events?t=…')` relative to the page.
  - On `snapshot`, redraw everything. On `tile`, update that `<g>` only. On `progress`, update the numbers, bars and areas.
  - On `error`, show "Connector stopped. Finds so far are kept.", close the source, and retry every 10 s with a new one.
  - Pause shows a `confirm()` first, then POSTs `pause`. Resume POSTs `resume`. Then the button relabels from the next `progress`.
  - Escape every name before inserting it (areas come from Colin's survey files).

- [ ] **Step 1: Write the failing tests.** Load `livePage(...)` in `new JSDOM(html, { runScripts: 'dangerously', beforeParse(w) { w.EventSource = FakeEventSource } })`, where the fake records instances and can `emit(type, data)`.
  - `has no external URLs`: the html does not match `/https?:\/\//`, except `http://www.w3.org/2000/svg`.
  - `draws one group per tile from a snapshot and an image only for done tiles`: 3 tiles (waiting, scanning, done) give 3 `g[id^="t-"]` and 1 `image`.
  - `a tile event changes only that tile`: a `done` event adds an `image` to `#t-0-1`.
  - `progress updates the percent`: `{done: 3, total: 4}` shows `75`.
  - `shows the stopped message on error and opens a new source after 10 s`: use fake timers.
  - `escapes area names`: the area name `<b>x</b>` appears as text, not as an element.
  - `turns motion off for reduced motion`: the html contains `prefers-reduced-motion: reduce`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/livePage.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `livePage`.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Add the live survey page".

### Task 6: Tool, wiring, index link and docs

**Files:**
- Create: `mcp/live/tools.ts`
- Modify: `mcp/server.ts`, `mcp/indexHtml.ts`, `docs/mcp.md`, `docs/ROADMAP.md`
- Test: `tests/mcp/liveTools.test.ts`, plus an added case in `tests/mcp/library.test.ts` (the index)

**Interfaces:**
- Consumes: `resolveTarget` (Task 2), `LiveServer` and `startLiveServer` (Task 4), `livePage` (Task 5), `Tool` and `ToolResult` from `mcp/tools.ts`.
- Produces:
  - `export function createLiveTools(deps: { jobs: JobManager; surveys: SurveyManager; ensureServer: () => Promise<LiveServer>; open: (url: string) => Promise<void> }): Record<string, Tool>` with the tool `open_live_view`.
    - Input: `{ survey_id?: string; job_id?: string }`.
    - Annotations: `readOnlyHint: true`, `idempotentHint: true`.
  - `writeIndex(jobs, surveys, liveUrl?: (t: LiveTarget) => string | null): string`: an optional third parameter.
- Rules:
  - The tool resolves the target. With nothing to show it answers "There is no scan or survey to show yet." With an unknown id it answers "No survey or scan <id>."
  - Otherwise it calls `ensureServer()`, opens `url(t)`, and answers "Opened the live view of <name>. It updates by itself and is only reachable from this Mac: <url>". If opening fails: "The live view is at <url>; open it in a browser on this Mac."
  - In `server.ts`, `ensureServer` memoises one `startLiveServer` promise with a `LiveHub` made at the same time. Pass `livePage` as `page`. Close the server in `transport.onclose` before the pool.
  - The index shows a "Live view" link on running scans and surveys only when the server is up.
  - In `docs/mcp.md`:
    - Replace "It has no web address. Only Claude Desktop on this Mac can use it." with "It has no public web address. The live view is a page only this Mac can open, at a private address that changes each time Claude Desktop starts."
    - Add `open_live_view` to the tools table.
    - Add "How is the survey going? Open the live view." to the examples.
  - Add a "Live survey map" entry to `docs/ROADMAP.md`.

- [ ] **Step 1: Write the failing tests**
  - `opens the running survey's live view`: a fake `ensureServer` and `open` record the URL.
  - `says when there is nothing to show`.
  - `says when the id is unknown`.
  - `falls back to giving the address when opening fails`.
  - `index links the live view only when the server is up`: with and without `liveUrl`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/liveTools.test.ts tests/mcp/library.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the tool, the wiring, the index link and the docs.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit` and `npm run mcp:build`. Expected: all pass, and `mcp/dist/server.mjs` builds.
- [ ] **Step 5:** Commit: "Add open_live_view and document the live view". Open the PR "Live survey map" with the spec link. Do not merge.

### Task 7: Check it on the Mac (Colin)

- [ ] Run `cd ~/KLIDAR && git fetch && git checkout claude/live-survey-map && npm ci && npm run mcp:build`, then restart Claude Desktop.
- [ ] Start a small scan (25 km²) and ask "open the live view". Expected: the page opens, and tiles turn to scanning and land with relief within a minute.
- [ ] Press Pause, then Resume. Expected: the scan stops and carries on, and finds are kept.
- [ ] Quit Claude Desktop with the page open. Expected: "Connector stopped." Reopen it: the page recovers within 10 s.
- [ ] Tell Claude whether to merge.
