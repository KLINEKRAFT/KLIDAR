# Scan Report and Showcase Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One consistent report for every scan and survey, with a real aerial photo over the lidar, saved Keep / Not sure / Reject decisions, and a showcase page built from the kept picks.

**Architecture:** `write_report` keeps writing one self-contained `report.html` as a read-only snapshot. The same page code is also served by the existing page server (`mcp/live/server.ts`), where it loads any pick on demand, saves decisions to `decisions.json` in the scan's folder, and builds `showcase.html`. All new report code lives in `mcp/report/`.

**Tech Stack:** TypeScript 5.9, Node 20+ (`node:http`, `node:fs`, `node:crypto`, global `fetch`), the existing PNG encoder (`mcp/png.ts`), Vitest 3 with jsdom loaded through `createRequire` as in `tests/mcp/livePage.test.ts`. No new runtime dependency.

**Spec:** `docs/superpowers/specs/2026-12-15-scan-report-design.md` (approved by Colin 2026-12-15). Read it first. Mockups: the "KLIDAR scan report options" design canvas, boards "R2 Report", "R2 Showcase", "B2 Survey folio" and "C Long-run opening".

**Scope:** build steps 1 to 4 of the spec, one PR per milestone below. The closer-look tools (height patch, sun angle, cross-section, older aerial years from Planetary Computer as in the app's Aerial year pick) get their own plan after these merge.

## Global Constraints

- `CLAUDE.md` holds. Tests first, suite green, `npx tsc --noEmit` clean before every commit. No emojis anywhere. Commit author `Colin Kline <colin.ikline@gmail.com>` with the trailer `Co-Authored-By: Claude <noreply@anthropic.com>`. Open a PR per milestone; merge only when Colin says so.
- The repo is public. No real coordinates, place names or scan data in code, tests or fixtures. Tests use made-up grids and the fake runner pattern in `tests/mcp/tools.test.ts`.
- Every page loads nothing from the internet. The file keeps the meta policy `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'`. Served pages use the live view's header policy unchanged.
- The only new outside request is the connector asking the USDA NAIP image service (`https://apps.geo.fpac.usda.gov`) for aerial photos. It is the service the app's Aerial photos layer already uses. The USGS NAIP Plus service is not used.
- Served pages get positions as page units. Latitude and longitude go to a served page only through the coordinates route.
- Coordinates that are off are absent from the file, not hidden by styling.
- Page scripts are plain script with no template literals, as in `mcp/reportHtml.ts` and `mcp/live/page.ts`.
- Look: bg `#0B0F14`, panels `#0E131A` at 90%, text `#E6ECF3`, muted `#93A1B3`, accent `#D9E8FF`, possibility `#FFDC78`. Geist and Geist Mono with system fallbacks. Chamfered cuts: 9 px on cards and buttons, 5 px on chips. The accent fill is used once per page, on KEEP. Hairlines `rgba(214,226,240,0.13)`. All motion stops under `prefers-reduced-motion`.
- Folio (print) colours: ground `#EEF1F4`, ink `#10161D`, muted `#4A5563`.
- Fixed copy: buttons `KEEP`, `NOT SURE`, `REJECT`; slider ends `LIDAR` and `AERIAL`; file notice `Open through Claude to review`; the opening line kept from today's report: `Every item here is a possibility picked out of 1 m lidar by shape. None is a known or recorded site, and most turn out to be natural rises or modern earthwork.`
- Reject reasons, key then label: `pond` Pond dam or spoil; `pad` Pad or building; `road` Road cut or fill; `natural` Natural knoll or terrace; `tree` Tree throw or brush pile; `pit` Pit or quarry; `fence` Fence or field edge; `artifact` Lidar artifact; `other` Other.
- Strong score is `STRONG_SCORE` (60) from `mcp/live/snapshot.ts`.

## Review Focus

1. **The aerial service is slow, down, or answers 200 with a JSON error or an empty picture.** The report is still written inside its time budget and that pick shows no slider. Test: Task 2.
2. **A scan is resumed after decisions were made, so ranks move.** Each decision stays on the same pick; a decision whose pick is gone stays in the file and is not shown. Test: Task 6.
3. **A stale tab posts a decision** (unknown pick, oversized body, bad JSON, or a second tab changed it first). Unknown pick 404, body over 4 KB 413, bad JSON 400, otherwise last write wins and the answer carries the fresh counts. Test: Task 8.
4. **A survey with 15,000 picks.** The data route answers in under 1 s and the page draws only the rows in view. Tests: Task 4 (windowed list) and Task 13 (timing).
5. **A scan with no possibilities, or picks whose lidar cannot be read.** The report shows an empty state, a pick without panels still opens, and `write_showcase` answers in plain words. Tests: Task 4, Task 5 and Task 10.

## File Structure

| File | Responsibility |
| --- | --- |
| `mcp/views.ts` (modify) | Clean separate panels beside the existing marked sheet |
| `mcp/lidarViews.ts` (modify) | Read clean panels and their ground window for one pick |
| `mcp/overview.ts` (modify) | Overview without rings and numbers |
| `mcp/aerial.ts` (create) | Ask the USDA NAIP service for an aerial JPEG of a window; cache it in the job folder |
| `mcp/pickId.ts` (create) | Stable, opaque id for a pick |
| `mcp/decisions.ts` (create) | Read and write `decisions.json` |
| `mcp/report/data.ts` (create) | Build the report's data for a scan |
| `mcp/report/page.ts` (create) | The report page (file and served) |
| `mcp/report/routes.ts` (create) | `/report/...` routes for the page server |
| `mcp/report/showcase.ts` (create) | Choose showcase picks, main doubt, build showcase data |
| `mcp/report/showcasePage.ts` (create) | The showcase page and its folio layout |
| `mcp/report/surveyData.ts` (create) | Survey map picture and survey report data |
| `mcp/report/tools.ts` (create) | `write_report`, `open_report`, `write_showcase` |
| `mcp/reportHtml.ts` (delete in Task 5) | Replaced by `mcp/report/page.ts`; `ReliefPatch` moves to `mcp/report/data.ts` |
| `mcp/live/server.ts` (modify) | Accept extra routes after its Host and token checks |
| `mcp/tools.ts`, `mcp/surveyTools.ts`, `mcp/review.ts`, `mcp/indexHtml.ts`, `mcp/server.ts`, `docs/mcp.md` (modify) | Wiring, decision filter, review file, index links, docs |

---

# Milestone 1: the new report look (file only)

### Task 1: Clean pictures

**Files:**
- Modify: `mcp/views.ts`, `mcp/lidarViews.ts`, `mcp/overview.ts`
- Test: `tests/mcp/views.test.ts` (create), `tests/mcp/overview.test.ts` (create)

**Interfaces:**
- Produces:
  - `export interface PanelSet { w: number; h: number; hillshade: Uint8ClampedArray; open: Uint8ClampedArray; contours: Uint8ClampedArray }` in `mcp/views.ts`
  - `export function panelSet(g: Grid): PanelSet`: the same three renders `candidatePanels` uses (`PARAMS`, `PANEL_VIEWS`), with no circle and no scaling.
  - `export interface PickWindow { zone: number; x0: number; y0: number; cell: number; w: number; h: number; ringFrac: number }` in `mcp/lidarViews.ts`. `x0`,`y0` are the grid's north-west corner in UTM metres; `ringFrac` is the pick's diameter over the window's width.
  - `export async function lidarPanels(c: Spot): Promise<{ panels: PanelSet; win: PickWindow } | null>`: uses the existing `around(c)`; null on any failure.
  - `composeOverview(job, cands, tileImage, numbered = 30, marks = true)`: with `marks` false it draws no rings, numbers, dots or edge lines.
  - `export const ringFracOf = (diameterM: number, g: Pick<Grid, 'w' | 'cell'>): number => diameterM / (g.w * g.cell)` in `mcp/lidarViews.ts`.

- [ ] **Step 1: Write the failing tests**
  - `panelSet returns three w*h grey layers with no red pixel`: a 40 x 40 grid with a 6-cell bump; each layer has length 1600; `hillshade` differs from `open`.
  - `candidatePanels is unchanged`: its raster for the same grid still holds a pixel equal to `[255, 70, 70]`.
  - `composeOverview with marks off holds no mark colour`: build a job with the fake runner; no pixel equals the `MARK` or `DOT` colours; with marks on, at least one does.
  - `ringFrac is diameter over window width`: a helper `ringFracOf(diameterM, g)` returns `18 / (g.w * g.cell)`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/views.test.ts tests/mcp/overview.test.ts`. Expected: FAIL, `panelSet is not a function`.
- [ ] **Step 3:** Implement the four items. Export `MARK` and `DOT` from `mcp/overview.ts` for the test.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Draw report pictures without baked marks".

### Task 2: Aerial photos

**Files:**
- Create: `mcp/aerial.ts`
- Test: `tests/mcp/aerial.test.ts`

**Interfaces:**
- Consumes: `PickWindow` (Task 1), `Area` from `mcp/jobs.ts`.
- Produces:
  - `export const AERIAL_SERVICE = 'https://apps.geo.fpac.usda.gov/geo-imagery/rest/services/naip/conus_naip/ImageServer'` (the same address as `NAIP` in `src/map/contextLayers.ts`; keep the two in step with a comment in each)
  - `export const AERIAL_TIMEOUT_MS = 12_000`, `export const AERIAL_MAX_PX = 1024`
  - `export function aerialUrlForWindow(win: PickWindow): string`: `AERIAL_SERVICE + '/exportImage'` with `bbox=x0,y0-h*cell,x0+w*cell,y0`, `bboxSR` and `imageSR` both the EPSG code that matches `toUtm` for `win.zone`, `size` = `w`,`h` scaled up to at most `AERIAL_MAX_PX` on the long side, `format=jpg`, `f=image`.
  - `export function aerialUrlForArea(a: Area, w: number, h: number): string`: `bbox=west,south,east,north`, `bboxSR=4326`, `imageSR=4326`, `size=w,h` (the overview raster's size, so the two line up).
  - `export type Fetcher = (url: string, o: { signal: AbortSignal }) => Promise<{ ok: boolean; headers: { get(k: string): string | null }; arrayBuffer(): Promise<ArrayBuffer> }>`
  - `export async function fetchAerial(url: string, fetcher: Fetcher = fetch, timeoutMs = AERIAL_TIMEOUT_MS): Promise<Uint8Array | null>`: null unless the answer is ok, its content type starts with `image/`, and its bytes start with the JPEG marker `FF D8`.
  - `export async function cachedAerial(folder: string, name: string, url: string, fetcher?: Fetcher): Promise<Uint8Array | null>`: reads `<folder>/aerial/<name>.jpg` when present, else fetches and writes it. `name` is `overview` or a pick id.

- [ ] **Step 1: Write the failing tests**
  - `the window address asks for the window's own bounds and projection`: for `{ zone: 15, x0: 500000, y0: 3900000, cell: 1, w: 200, h: 160, ringFrac: .1 }` the URL holds `bbox=500000,3899840,500200,3900000` and the same EPSG code in `bboxSR` and `imageSR`, and `size=1024,819`.
  - `the area address is in degrees at the size given`.
  - `a JSON error answered with 200 gives null`: fetcher returns ok with `content-type: application/json`.
  - `bytes that are not a JPEG give null`.
  - `a fetch that never answers gives null after the timeout`: `timeoutMs = 20`.
  - `cachedAerial fetches once`: second call does not call the fetcher; the file exists under `aerial/`.
  - `cachedAerial refuses a name with a slash or dots`: returns null and writes nothing.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/aerial.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Names must match `/^[a-z0-9-]{1,64}$/`.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Fetch and keep aerial photos for a report".

### Task 3: Pick ids and report data

**Files:**
- Create: `mcp/pickId.ts`, `mcp/report/data.ts`
- Test: `tests/mcp/reportData.test.ts`

**Interfaces:**
- Produces:
  - `export function pickId(jobId: string, c: Pick<JobCandidate, 'tile' | 'lat' | 'lng'>): string`: the first 12 hex characters of the SHA-256 of `jobId|tile|lat.toFixed(6)|lng.toFixed(6)`.
  - In `mcp/report/data.ts`: `ReliefPatch` (moved from `mcp/reportHtml.ts`) and
  ```ts
  export type DecisionKind = 'keep' | 'unsure' | 'reject';
  export interface PickSummary { id: string; rank: number; score: number; d: number; h: number; alt: string; fx: number; fy: number; area?: number; decision?: DecisionKind; reason?: string }
  export interface PickDetail { id: string; evidence: string[]; parts?: ScoreComponents; ringFrac?: number; panels?: { hillshade: string; open: string; contours: string }; aerial?: string; relief?: ReliefPatch; points?: PointPatch; note?: string; coords?: [number, number] }
  export interface ReportFacts { name: string; date: string; tiles: number; read: number; failed: number; engine: string; minScore: number; km2: string; possibilities: number; strong: number; top: number; tooLarge: number }
  export interface ReportData { kind: 'scan' | 'survey'; id: string; facts: ReportFacts; overview: string; overviewAerial?: string; aspect: number; picks: PickSummary[]; details: Record<string, PickDetail>; reasons: { key: string; label: string }[]; coordinates: boolean; written: string }
  export function summarise(job: Job, cands: JobCandidate[], decisions?: Record<string, { decision: DecisionKind; reason?: string }>): PickSummary[]
  export function factsFor(job: Job, cands: JobCandidate[]): ReportFacts
  ```
  `d` is whole metres, `h` one decimal, `fx`,`fy` as today (`(lng - west) / (east - west)`, `(north - lat) / (north - south)`). `tooLarge` counts picks with no `components`. `top` is the highest score, 0 when there are none. Image fields hold a data URL in the file and a route address when served.

- [ ] **Step 1: Write the failing tests**
  - `pickId is 12 hex characters and stable`; `differs when the tile or the position differs`; `holds no digits of the coordinate` (the id does not contain `lat.toFixed(3)` without its dot).
  - `summarise carries rank, score, size and fractions but no latitude or longitude`: `JSON.stringify(summarise(...))` contains neither `"lat"` nor `"lng"`.
  - `summarise applies decisions by pick id`.
  - `factsFor counts strong at 60 and large rises without parts`; `factsFor on no candidates gives zeros`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/reportData.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Report data with stable pick ids".

### Task 4: The page: top, map and list

**Files:**
- Create: `mcp/report/page.ts`
- Test: `tests/mcp/reportPage.test.ts`

**Interfaces:**
- Consumes: `ReportData` (Task 3).
- Produces: `export function reportPage(o: { mode: 'file'; data: ReportData } | { mode: 'served'; id: string; token: string; name: string }): string`. In file mode the data sits in a `<script type="application/json" id="data">` block made with the `safeJson` approach from `mcp/reportHtml.ts`. The page script reads it into one `state` object and renders from it.

Layout as board "R2 Report": the top line, the large possibilities number with `SCORE 60+`, `TOP SCORE`, `TOO LARGE TO JUDGE`, the hairline, then map and list side by side (they stack under 760 px). Rings are buttons placed at `fx`,`fy` over the overview; a ring is larger from score 60 and largest when selected. The list shows only the rows in view (fixed row height 48 px, a spacer above and below). Sort buttons `SCORE`, `SIZE`, `HEIGHT`. Filters: lowest score (number input), look-alike (select built from the picks).

- [ ] **Step 1: Write the failing tests** (jsdom, as `livePage.test.ts`)
  - `shows the scan name, the opening line and the four numbers`.
  - `draws one ring per pick at its fraction`: a pick with `fx .25, fy .5` has style `left: 25%; top: 50%`.
  - `selecting a ring selects its row and the other way round`: `aria-pressed="true"` on both.
  - `sorting by size reorders the rows`.
  - `the lowest-score filter hides rows and rings below it`.
  - `a list of 5,000 picks renders fewer than 80 rows`.
  - `a scan with no possibilities says "Nothing scored high enough to list."` and draws no rings.
  - `the page text holds no script-closing sequence from a hostile name`: name `</script><b>` is escaped.
  - `the file has the strict policy and no http address`: the meta policy string is present; the page holds no `http://` or `https://`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/reportPage.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement the page shell, styles and this much script.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "New report page: map and list".

### Task 5: The selected pick, the aerial slider, and `write_report`

**Files:**
- Modify: `mcp/report/page.ts`, `mcp/tools.ts`, `mcp/server.ts`, `docs/mcp.md`
- Create: `mcp/report/tools.ts`
- Delete: `mcp/reportHtml.ts` (move the 3D point view and relief script into `mcp/report/page.ts` unchanged)
- Test: `tests/mcp/reportPage.test.ts`, `tests/mcp/reportTools.test.ts` (create; move the `write_report` and `open_report` cases out of `tests/mcp/tools.test.ts`)

**Interfaces:**
- Consumes: `lidarPanels` (Task 1), `cachedAerial`, `aerialUrlForWindow`, `aerialUrlForArea` (Task 2), `pickId`, `summarise`, `factsFor` (Task 3), `reportPage` (Task 4), `encodePng`, `composeOverview`.
- Produces:
  - `export interface ReportDeps extends ToolDeps { panels?(c: JobCandidate): Promise<{ panels: PanelSet; win: PickWindow } | null>; aerial?(folder: string, name: string, url: string): Promise<Uint8Array | null>; aerialBudgetMs?: number }`
  - `export const AERIAL_BUDGET_MS = 20_000`
  - `export async function buildScanData(job: Job, cands: JobCandidate[], folder: string, deps: ReportDeps, o: { top: number; coordinates: boolean; decisions?: Record<string, { decision: DecisionKind; reason?: string; note?: string }> }): Promise<ReportData>`: file-mode data with data URLs.
  - `export function createReportTools(d: { jobs: JobManager } & ReportDeps): Record<string, Tool>` giving `write_report` and `open_report`. `write_report` gains `coordinates: boolean` (default true). Its chat answer, `report.md`, `overview.png` and `sheets/` are unchanged.
  - `mcp/tools.ts` no longer defines `write_report` or `open_report`; `mcp/server.ts` spreads `createReportTools` after `createTools`.

Page additions, as board "R2 Report": under the map a range input (0 to 100, default 0) between `LIDAR` and `AERIAL` that sets the opacity of the aerial over the overview and over the selected pick's hillshade panel; hidden when there is no `overviewAerial`. The selected pick shows the three panels with a ring of width `ringFrac`, the score parts as hairline bars (`Scales`, `Dome`, `Roundness`, `Height`, then what was taken off), the evidence lines, and the 3D view. A pick with no detail in the file shows `Open through Claude to see this pick.` Coordinates show with Copy and a `Hide coordinates` switch only when `data.coordinates` is true.

- [ ] **Step 1: Write the failing tests**
  - Page: `moving the slider sets the aerial's opacity on the map and the selected panel` (value 40 gives `opacity: 0.4`); `no aerial, no slider`; `a pick with no panels still shows its evidence`; `a pick with a relief and no points shows the relief view`; `a pick outside the detailed set shows the open-through-Claude line`; `with coordinates off the page holds no latitude or longitude` (search the HTML for each pick's `lat.toFixed(3)` and `lng.toFixed(3)`).
  - Tools: `write_report saves report.html built by the new page` (holds `id="data"`); `the overview in the page has no mark colour but overview.png still has`; `aerial that fails leaves the report written` (aerial dep returns null; no `overviewAerial`); `aerial slower than the budget is left out` (`aerialBudgetMs: 30` and an aerial dep that resolves after 500 ms: the handler resolves before a 300 ms timer and the page has no `overviewAerial`); `coordinates false writes no coordinate`; the moved `write_report` and `open_report` cases still pass.
- [ ] **Step 2:** Run both test files. Expected: FAIL.
- [ ] **Step 3:** Implement. Gather panels, aerial and points together, a few at a time, each under its budget, as `gatherPoints` does now.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `npx tsc --noEmit`. Expected: PASS. Then build the connector (`npm run mcp:build`) and open a report written from a test scan; check it at 1280 wide and at 390 x 844.
- [ ] **Step 5:** Update `docs/mcp.md` ("The interactive report" and the first list: add the aerial request to USDA). Commit: "Report: selected pick, aerial slider, new write_report". Open PR 1.

---

# Milestone 2: the served report and decisions

### Task 6: Decision store

**Files:**
- Create: `mcp/decisions.ts`
- Test: `tests/mcp/decisions.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const REASONS: readonly { key: string; label: string }[]   // the nine in Global Constraints, in that order
  export interface Decision { decision: DecisionKind; reason?: string; note?: string; at: string }
  export class DecisionStore {
    constructor(jobs: Pick<JobManager, 'folder' | 'get'>, now?: () => Date)
    all(jobId: string): Record<string, Decision>
    set(jobId: string, pick: string, d: { decision: DecisionKind; reason?: string; note?: string } | null): Result<true>
    counts(jobId: string, live: readonly string[]): { reviewed: number; keep: number; unsure: number; reject: number }
  }
  ```
  The file is `decisions.json` in the job folder: `{ "v": 1, "picks": { "<pickId>": Decision } }`, written to a temporary name and renamed. `set` with null clears. `reason` is kept only with `reject`, at most 80 characters; `note` at most 500. `counts` counts only ids in `live`.

- [ ] **Step 1: Write the failing tests**
  - `a decision survives a new store on the same folder`.
  - `null clears a decision`.
  - `a reason is dropped unless the decision is reject`; `a long note is cut to 500`.
  - `an unknown job gives an error and writes nothing`.
  - `a damaged file reads as empty and the next set replaces it`.
  - `counts ignores decisions whose pick is no longer in the scan` (Review Focus 2): decide on two ids, pass one as live, expect `reviewed: 1`; the other id is still in the file.
  - `decisions follow the same pick after ranks move`: with the fake runner, decide on a pick, resume so a higher-scoring pick appears, and `summarise` still shows the decision on the pick with the same `pickId`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/decisions.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Keep review decisions in the scan folder".

### Task 7: Report routes on the page server (reading)

**Files:**
- Modify: `mcp/live/server.ts`, `mcp/live/controller.ts`
- Create: `mcp/report/routes.ts`
- Test: `tests/mcp/reportRoutes.test.ts`, `tests/mcp/liveServer.test.ts` (add one case)

**Interfaces:**
- Consumes: `DecisionStore` (Task 6), `summarise`, `factsFor`, `pickId`, `lidarPanels`, `cachedAerial`, `reportPage`.
- Produces:
  - In `mcp/live/server.ts`: `export interface RouteCtx { path: string; method: string; params: URLSearchParams; req: IncomingMessage; res: ServerResponse; token: string; sameOrigin: boolean; send: typeof send; json: typeof json }` and `export type PageRoute = (c: RouteCtx) => boolean | Promise<boolean>`. `LiveServerDeps.routes?: PageRoute[]`. After the Host and token checks, each route is tried before the `/live/` pattern; the first to return true has handled the request. `LiveServer` gains `reportUrl(id: string): string` returning `http://127.0.0.1:<port>/report/<id>?t=<token>`. `LiveControllerDeps.routes?: PageRoute[]` passes through.
  - `export function reportRoutes(d: { jobs: JobManager; decisions: DecisionStore; deps: ReportDeps }): PageRoute` handling, for a job id `<id>` and a pick id `<p>`:
    - `GET /report/<id>`: the page in served mode, with the live view's policy header.
    - `GET /report/<id>/data`: `ReportData` with `details: {}`, `coordinates: false`, and `overview` and `overviewAerial` as route addresses.
    - `GET /report/<id>/overview.png`, `GET /report/<id>/aerial.jpg`.
    - `GET /report/<id>/pick/<p>`: `PickDetail` with panel and aerial fields as route addresses, with relief and points, without `coords`.
    - `GET /report/<id>/pick/<p>/hillshade.png`, `open.png`, `contours.png`, `aerial.jpg`.
    - `GET /report/<id>/coords`: `{ "<pickId>": [lat, lng] }`.
  - Ids must match `/^[a-z0-9][a-z0-9-]{0,119}$/` and pick ids `/^[0-9a-f]{12}$/`. Panels and points are kept in the job folder under `cache/<p>/` so each is read once.

- [ ] **Step 1: Write the failing tests** (start the real server on port 0, as `liveServer.test.ts`)
  - `refuses a report request with no token, a wrong token or a wrong Host with 403`.
  - `serves the page with the policy header`.
  - `the data holds no latitude or longitude`: the body contains neither `"lat"`, `"lng"` nor any pick's `lat.toFixed(3)`.
  - `a pick's detail holds no coordinate; the coords route does`.
  - `an unknown scan, a malformed pick id, or a pick that is not in the scan gives 404`.
  - `a pick whose lidar cannot be read gives its detail without panels` (panels dep returns null).
  - `the second request for a panel does not read the lidar again`.
  - `live routes still work with report routes installed` (in `liveServer.test.ts`).
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. Add the page's served mode: it fetches `data` on load, a pick's detail when selected, and `coords` when `Show coordinates` is pressed.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Serve the report from the page server".

### Task 8: Saving decisions and the review controls

**Files:**
- Modify: `mcp/report/routes.ts`, `mcp/report/page.ts`
- Test: `tests/mcp/reportRoutes.test.ts`, `tests/mcp/reportPage.test.ts`

**Interfaces:**
- Produces: `POST /report/<id>/decide` with a JSON body `{ "pick": "<p>", "decision": "keep" | "unsure" | "reject" | null, "reason"?: string, "note"?: string }`. Answers `{ "ok": true, "counts": { reviewed, keep, unsure, reject } }`. `export const MAX_BODY = 4096`.

Page, as board "R2 Report": `KEEP` (accent fill, 52 px tall), then `NOT SURE` and `REJECT` side by side. After a decision the next pick with no decision in the current sort is selected. `REJECT` opens the nine reasons as chips; choosing one saves it, and `REJECT` alone saves with no reason. A one-line note field saves on blur. Pressing the current decision again clears it. Keys on the page: `K`, `N`, `R`, and the arrow keys to move; keys are ignored while a field has focus. The list header reads `REVIEWED <n> OF <total> · KEPT <n> · NOT SURE <n>`. A decision filter joins the others: all, to review, kept, not sure, rejected. Rows and rings show the decision (kept in the accent colour, rejected dimmed). In file mode the buttons are replaced by `Open through Claude to review` and decisions show as they stood.

- [ ] **Step 1: Write the failing tests**
  - Routes: `a decision is saved and comes back in the data`; `null clears it`; `a POST from another Origin gets 403`; `an unknown pick gets 404`; `a body over 4096 bytes gets 413`; `bad JSON gets 400`; `a decision other than the three gets 400`; `two posts on one pick: the last wins and its answer carries the new counts` (Review Focus 3).
  - Page: `K keeps the selected pick and moves to the next undecided one`; `REJECT then a reason posts both`; `pressing KEEP on a kept pick clears it`; `keys do nothing while the note field has focus`; `the header counts follow the answer's counts`; `the decision filter shows only kept picks`; `file mode shows the notice and no buttons`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Review decisions in the served report".

### Task 9: Tools, review file, index, docs

**Files:**
- Modify: `mcp/report/tools.ts`, `mcp/tools.ts`, `mcp/surveyTools.ts`, `mcp/review.ts`, `mcp/indexHtml.ts`, `mcp/server.ts`, `docs/mcp.md`
- Test: `tests/mcp/reportTools.test.ts`, `tests/mcp/tools.test.ts`, `tests/mcp/surveyTools.test.ts`, `tests/mcp/library.test.ts`

**Interfaces:**
- Consumes: `DecisionStore`, `LiveController.ensureServer`, `LiveServer.reportUrl`.
- Produces:
  - `createReportTools(d: { jobs: JobManager; decisions: DecisionStore; ensureServer?: () => Promise<LiveServer> } & ReportDeps)`.
  - `open_report`: starts the page server and opens `reportUrl(id)`; when the server cannot start it opens `report.html` and says so. It no longer needs `report.html` to exist first.
  - `write_report` writes the decisions as they stand into the file.
  - `list_candidates` and `survey_candidates` take `decision?: 'keep' | 'unsure' | 'reject' | 'none'` and add `decision: kept (pond dam or spoil)` style text to each line that has one.
  - `ReviewCandidate` gains `decision?: DecisionKind` and `reason?: string`. A reason that is not one of the nine keys is written only when `include_names` is true.
  - `buildIndexHtml` gains a fourth optional parameter `reportUrl?: (id: string) => string | null`; a scan's row links to the served report when it is non-null, and to `report.html` when that file exists.
  - `mcp/server.ts`: one `DecisionStore`; `reportRoutes` passed to `createLiveController`.

- [ ] **Step 1: Write the failing tests**: `open_report opens the served address`; `open_report falls back to the file when the server cannot start`; `list_candidates with decision keep lists only kept picks`; `the review file carries decisions and no coordinates`; `a free-text reason is left out of review.json and kept in review-named.json`; `the index links to the served report while the server is up`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `tsc`. Expected: PASS. Build the connector and review a test scan end to end: decide, restart Claude Desktop, reopen, decisions are there.
- [ ] **Step 5:** Update `docs/mcp.md` (tools table, "The interactive report", "The live view" address section, "Review file"). Commit: "Open the served report; decisions in lists and the review file". Open PR 2.

---

# Milestone 3: the showcase

### Task 10: Showcase picks and data

**Files:**
- Create: `mcp/report/showcase.ts`
- Test: `tests/mcp/showcase.test.ts`

**Interfaces:**
- Consumes: `Decision`, `pickId`, `scrubEvidence` from `mcp/review.ts`, `PickDetail`.
- Produces:
  ```ts
  export const MAX_CHAPTERS = 12;
  export type PickRule = 'kept' | { min_score?: number; limit?: number; ranks?: number[] };
  export function choosePicks<T extends JobCandidate>(cands: T[], decisionOf: (c: T) => Decision | undefined, rule?: PickRule): { picks: T[]; reviewed: boolean }
  export function mainDoubt(c: JobCandidate, d: Decision | undefined, given: string | undefined): string
  export interface Chapter { n: string; rank: number; score: number; held: boolean; d: number; h: number; alt: string; evidence: string[]; doubt: string; ringFrac?: number; hillshade?: string; open?: string; contours?: string; aerial?: string; relief?: ReliefPatch; points?: PointPatch; coords?: [number, number] }
  export interface ShowcaseData { title: string; date: string; engine: string; sentence: string; hero: string; band: { possibilities: number; strong: number; top: number; tallest: number; widest: number }; chapters: Chapter[]; rest: { rank: number; score: number; d: number; thumb?: string }[]; ledger: { rank: number; score: number; d: number; h: number; alt: string }[]; plate0: { image: string; marks: { n: number; fx: number; fy: number }[] }; reviewed: boolean; coordinates: boolean }
  export async function buildShowcaseData(job: Job, cands: JobCandidate[], folder: string, deps: ReportDeps, o: { decisions: Record<string, Decision>; rule?: PickRule; doubts?: Record<string, string>; title?: string; coordinates: boolean }): Promise<ShowcaseData>
  ```
  Rules: `choosePicks` with `'kept'` or no rule returns the kept picks best first, at most `MAX_CHAPTERS`; with none kept and no rule it returns the top five by score and `reviewed: false`. A rule object filters by `min_score`, then `ranks`, then `limit` (default and cap `MAX_CHAPTERS`). `mainDoubt` order: the decision's note; `given`; the look-alike label when it is not `Unknown`, as `Flagged as a possible <label lower-cased>.`; else the lowest of the four score parts as `<Scales|Dome match|Roundness|Height> is the weak part, at <n>%.`; a large rise with none of these gives `Too large to judge by shape alone.` `held` is true when the evidence holds `Score held at 70`. Evidence is at most three lines, each through `scrubEvidence`. `sentence` is `<Count in words, capitalised> rises picked by shape from 1 m lidar. <n> score 60 or more.` With `coordinates` false no `coords` is set and `title` defaults to `Scan of <date>`, not the scan's name.

- [ ] **Step 1: Write the failing tests**
  - `kept picks come best first and stop at 12`.
  - `with nothing kept the top five are chosen and reviewed is false`.
  - `a rule of min_score 85 and limit 3 returns three picks at 85 or more`.
  - `mainDoubt prefers the note, then the given text, then the look-alike, then the weakest part`: four cases with exact strings, for example `Roundness is the weak part, at 43%.` and `Flagged as a possible pond dam.`
  - `with coordinates off the data holds no latitude, longitude, area box, scan name, road name or well name`: evidence `Mapped road 12 m away (County Road 5)` comes out as `Mapped road 12 m away`; `JSON.stringify(data)` contains none of the job's area numbers to three decimals.
  - `a scan with no possibilities throws ShowcaseEmpty` (an exported error class), which the tool turns into words in Task 12 (Review Focus 5).
  - `a pick with no panels still becomes a chapter`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/showcase.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Choose showcase picks and build its data".

### Task 11: The showcase page and its folio

**Files:**
- Create: `mcp/report/showcasePage.ts`
- Test: `tests/mcp/showcasePage.test.ts`

**Interfaces:**
- Consumes: `ShowcaseData` (Task 10); the 3D view script from `mcp/report/page.ts`, exported there as `export const POINT_VIEW_JS: string` and `export const POINT_VIEW_CSS: string`.
- Produces: `export function showcasePage(data: ShowcaseData): string`. One self-contained file with the file policy.

Screen layout as board "R2 Showcase": hero (the overview, slow drift, title at `clamp(64px, 11vw, 152px)` weight 200); the numbers band; one chapter per pick, sides alternating, with the picture that swipes between lidar and aerial (a full-size transparent range input over it, the aerial clipped from the left at the slider's value, a visible handle, default 50), the chapter number in `#FFDC78`, the size as heading, the line `rank <r> · score <s>[, held] · look-alike: <alt>`, the evidence, `THE MAIN DOUBT`; under it four squares: `OPENNESS`, `0.25 M CONTOURS`, `3D VIEW` (the point view, turning one turn in 80 s, still under reduce-motion), `AERIAL`. Then `ALSO ON THIS SCAN`. With `reviewed` false the band adds `NOT REVIEWED YET`. A chapter with no aerial shows the lidar picture with no swipe.

Folio layout as board "B2 Survey folio": title, facts table, plate 0 with numbered marks, the ledger as a plain `<table>` of every pick, then one plate per chapter with its two small insets. A `Print version` button switches `data-view` on `<body>` between `screen` and `folio`; `@media print` always applies the folio rules.

- [ ] **Step 1: Write the failing tests**
  - `one chapter per pick, numbered 01, 02`.
  - `dragging the swipe sets the aerial's clip`: value 30 gives `clip-path: inset(0px 0px 0px 30%)` (accept the browser's spelling of zero).
  - `a chapter with no aerial has no range input`.
  - `the Print version button switches the body to the folio`.
  - `the print stylesheet names the folio rules` (the style text holds `@media print`).
  - `the ledger lists every pick`.
  - `not reviewed shows NOT REVIEWED YET`.
  - `the file has the strict policy and no http address`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/showcasePage.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Showcase page with swipe and print folio".

### Task 12: `write_showcase` and the Build showcase button

**Files:**
- Modify: `mcp/report/tools.ts`, `mcp/report/routes.ts`, `mcp/report/page.ts`, `docs/mcp.md`
- Test: `tests/mcp/reportTools.test.ts`, `tests/mcp/reportRoutes.test.ts`

**Interfaces:**
- Produces:
  - Tool `write_showcase`: `job_id`, `picks?: 'kept' | { min_score?, limit?, ranks? }`, `doubts?: Record<string, string>` keyed by rank, `title?: string`, `include_coordinates?: boolean` (default false), `open?: boolean` (default true). Writes `showcase.html` in the scan's folder. Its answer names the file, says how many chapters and whether they were reviewed, and, when coordinates are off, ends with: `Coordinates are left out, but someone who knows the ground could still match the aerial photo or the hillshade.` On no possibilities: `This scan has no possibilities, so there is nothing to show.`
  - `POST /report/<id>/showcase` (same Origin rule, empty body): writes it with the kept rule and opens it; answers `{ "ok": true, "chapters": n, "reviewed": boolean }`.
  - The served report gets an outline button `BUILD SHOWCASE` at the right of the top line. The mockup's `RESCAN` and `EXPORT` buttons are not built.

- [ ] **Step 1: Write the failing tests**: `write_showcase writes showcase.html from the kept picks`; `with nothing kept it says the top five were used and are not reviewed`; `the answer ends with the anonymity line when coordinates are off and not when they are on`; `include_coordinates puts coordinates in the file`; `an empty scan answers in words and writes nothing`; `the showcase route refuses another Origin`; `the button posts and shows the count`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. The tool description tells Claude to use this tool for any showcase or picture page of scan results and never to build one by hand.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `tsc`. Expected: PASS. Build the connector, keep three picks on a test scan, build the showcase, print it to PDF and check the folio.
- [ ] **Step 5:** Update `docs/mcp.md` (tools table and a "The showcase" section with the anonymity note). Commit: "write_showcase and Build showcase". Open PR 3.

---

# Milestone 4: the survey report

### Task 13: Survey map and data

**Files:**
- Create: `mcp/report/surveyData.ts`
- Test: `tests/mcp/surveyData.test.ts`

**Interfaces:**
- Consumes: `buildSnapshot`, `projectionFor`, `LiveSnapshot` from `mcp/live/snapshot.ts`; `coreRaster` from `mcp/live/tileImage.ts`; `SurveyManager.candidates`, `counts`; `DecisionStore`; `pickId`.
- Produces:
  - `export const SURVEY_MAP_PX = 1800`
  - `export function composeSurveyMap(s: Survey, jobs: JobManager, surveys: SurveyManager): { image: Raster; aspect: number }`: every read tile's hillshade pasted at its snapshot position on the page background colour; unread and no-lidar tiles left blank.
  - `export interface SurveyFacts extends ReportFacts { reviewed: number; areas: { name: string; tiles: number; read: number; seconds?: number; state: string }[] }`
  - `export function surveySummaries(s: Survey, jobs: JobManager, surveys: SurveyManager, decisions: DecisionStore): { picks: PickSummary[]; jobOf: Map<string, string> }`: one summary per `SurveyCandidate`, `rank` set to `overall`, `area` set to the area's index, `fx` = snapshot `x`, `fy` = snapshot `y / aspect`; `jobOf` maps pick id to job id.
  - `export function surveyFacts(...): SurveyFacts`.

- [ ] **Step 1: Write the failing tests**
  - `the map places two areas' tiles apart and leaves an unread tile blank`.
  - `summaries carry the overall rank, the area index and no coordinate`.
  - `jobOf finds each pick's scan`.
  - `facts add the areas with tiles, read and seconds`.
  - `15,000 picks summarise in under 1 s` (Review Focus 4): a fake survey of 300 areas with 50 picks each.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/surveyData.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the tests and `tsc`. Expected: PASS.
- [ ] **Step 5:** Commit: "Survey map and survey report data".

### Task 14: The survey in the page, routes and tools

**Files:**
- Modify: `mcp/report/page.ts`, `mcp/report/routes.ts`, `mcp/report/tools.ts`, `mcp/report/showcase.ts`, `mcp/indexHtml.ts`, `mcp/server.ts`, `docs/mcp.md`
- Test: `tests/mcp/reportPage.test.ts`, `tests/mcp/reportRoutes.test.ts`, `tests/mcp/reportTools.test.ts`

**Interfaces:**
- Consumes: Task 13; `resolveTarget` to tell a survey id from a job id.
- Produces:
  - Page: when `data.kind` is `survey` the top is board "C Long-run opening": tiles scanned as the large number, then `POSSIBILITIES`, `SCORE 60+`, `REVIEWED`, and under the hairline one row per area (name, `<tiles> tiles · <minutes> min`, a hairline bar scaled to the largest area). The list rows add the area name. The aerial slider is shown only on the selected pick.
  - Routes: every `/report/<id>` route accepts a survey id. `overview.png` is the survey map. A pick's routes and `decide` find its scan through `jobOf`; decisions are saved in that scan's folder.
  - Tools: `write_report`, `open_report` and `write_showcase` take `survey_id` in place of `job_id` (exactly one is required). The survey's files are `survey.html` and `showcase.html` in the survey folder. The showcase hero for a survey is the survey map.
  - Index: a survey's row links to its served report and to `survey.html` when it exists.
  - `createReportTools` and `reportRoutes` each gain `surveys: SurveyManager`.
  - `export async function buildSurveyShowcaseData(s: Survey, picks: SurveyCandidate[], folder: string, deps: ReportDeps, o: { decisionOf: (c: SurveyCandidate) => Decision | undefined; rule?: PickRule; doubts?: Record<string, string>; title?: string; coordinates: boolean; hero: string }): Promise<ShowcaseData>` in `mcp/report/showcase.ts`, sharing the chapter builder with `buildShowcaseData`. Chapter ranks are the overall ranks.

- [ ] **Step 1: Write the failing tests**: `a survey page shows the tile total and one bar per area`; `a decision on a survey pick is saved in its own scan's folder`; `the same decision shows when that scan's own report is opened`; `write_report with a survey_id writes survey.html`; `write_showcase with a survey_id uses kept picks from every area`; `giving both ids or neither is refused in words`; `a survey's pick that is not in it gives 404`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npx vitest run tests/mcp`, `npm test` and `npx tsc --noEmit`. Expected: PASS. Build the connector and open the report of a real survey on the Mac; scroll the list and review a few picks.
- [ ] **Step 5:** Update `docs/mcp.md` ("Bulk surveys"). Commit: "Survey report, review across areas". Open PR 4.
