# Oklahoma shapes (platforms, groups, rings) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the scan engine list platform mounds, mound groups and ring earthworks as their own kinds of possibility, and stop calling a clean platform a house pad.

**Architecture:** Three milestones, a PR each. Milestone 1 gives every candidate a `kind`, adds platform measures to a traced rise, makes the pad rule need a reason and scores flat-topped rises against a flat-top template. Milestone 2 adds a sameness check and a pure group finder that runs over the rises already traced. Milestone 3 lifts the ridge pass's curvature tracing into a shared module, runs it for troughs, fits circles to the ditch ribbons and lists rings, with the rise inside a ring measured from the ring's floor.

**Tech Stack:** TypeScript 5.9, Vitest 3, no new dependencies. Engine code in `src/scan/`, shared by the phone worker, `api/hunt-work` and the Mac connector (`mcp/`). Benchmark in `bench/`.

**Spec:** `docs/superpowers/specs/2026-12-15-oklahoma-shapes-design.md`

## Global Constraints

- **Order and versions:** milestone 1 = engine `0.12.0`, milestone 2 = `0.13.0`, milestone 3 = `0.14.0`. One PR per milestone, each off `main` after the one before is merged. Merge only when Colin says so.
- **Benchmark gate (from the spec, measured against the D1 `0.11.0` run, the score fixes that land first; see `2026-12-15-score-fixes.md`):** no labelled mound loses its 50+ or 70+ standing; background at 70+ rises by no more than 0.2 per km2 for all three milestones together; rings on background stay under 0.1 per km2 and groups under 0.05 per km2. Both runs go in the PR description. The labels live on Colin's Mac in `bench/data/` (git-ignored). A session without them writes the code and tests, opens the PR as a draft, and says the benchmark is still to run; it never reports the gate as met.
- **Every threshold and weight below is a starting value.** Change one only to meet a test or the gate, and record the final value in the ROADMAP entry. Never loosen a negative test (a pad that must stay a pad, a bend that must not be a ring) to make a positive one pass.
- **Time and memory:** `npm run bench -- measure` (Task 1) must stay within 1.25 times its `0.11.0` (D1) time after each milestone. No new full-size `Float32Array` or `Float64Array` outlives the pass that makes it.
- **No positions in git:** tests use synthetic ground from `tests/scan/synth.ts` and the four fixtures already saved. No new real-ground fixture. No coordinates in docs, tests or commit messages.
- **Labels describe the shape only:** never "fort", "Wichita", "Caddo" or "temple". No emojis anywhere. No copy that encourages visiting, digging or sharing.
- **No database change and no migration.** `finds` and `hunt_candidates` keep their columns. `hunt_submit` reads named keys, so an extra `kind` key in a submitted row is ignored.
- **Imports:** new files under `src/scan/` end their relative imports in `.js`, as the engine files do (`tests/api/esmImports.test.ts` checks everything `api/` reaches).
- **Tests first.** `npm test` green and `npx tsc --noEmit` clean before every commit. Author `Colin Kline <colin.ikline@gmail.com>`, trailer `Co-Authored-By: Claude <noreply@anthropic.com>`.

## Review Focus

- A real group of built mounds that are all alike (the Mound City group, which `FIELD_TALL_M` exists to spare) hit by the new sameness rule: labelled mounds must not drop. Task 6 has the benchmark step and the fallback.
- One rise traced twice (the whole footprint and its split parts) counted as two group members: Task 7 test "a joined footprint and its parts".
- An old river bend, a pond rim or a drive loop read as a ring: Task 10 negative tests.
- A closed ring's inside traced as one wide mound, hiding the mound at its centre: Task 11 test "council circle".
- Rows saved without a kind (every find and phone hunt row, and every scan made before this): titles and size lines must still be right from the label alone. Task 1 `kindOf` tests.
- A ring cut by the edge of the scan: no throw, and never listed with a size larger than what was seen. Task 10 test "ring at the edge".

## File Structure

| File | Role |
| --- | --- |
| `src/scan/kinds.ts` (new) | `CandidateKind`, the ring and group labels, `kindOf` |
| `src/scan/altText.ts` | titles, size lines and look-alike lines by kind |
| `src/scan/blobs.ts` | new measures on a rise; `risesAbove` (milestone 3) |
| `src/scan/context.ts` | pad rule with reasons; sameness check |
| `src/scan/platform.ts` (new) | platform test and flat-top match |
| `src/scan/groups.ts` (new) | group finder and score, pure geometry |
| `src/scan/ribbons.ts` (new) | curvature masks and ribbon tracing, moved from `ridges.ts` |
| `src/scan/rings.ts` (new) | circle fit, ring finder, ring score |
| `src/scan/pipeline.ts` | wires each pass in; sets `kind` |
| `mcp/*`, `bench/*` | carry and show `kind`; benchmark by kind; `measure` |

---

## Milestone 1: kind, pad rule and platforms (engine 0.12.0)

### Task 1: Baseline numbers and the candidate kind

**Files:**
- Create: `src/scan/kinds.ts`
- Modify: `src/scan/pipeline.ts`, `src/scan/candidates.ts`, `src/scan/altText.ts`, `src/state/store.ts`, `src/hunt/scanTile.ts`, `src/ui/dock.ts`, `src/ui/candidateSheet.ts`, `src/hunt/huntsPage.ts`, `src/notebook/findSheet.ts`, `bench/cli.ts`, `bench/metrics.ts`, `docs/bench.md`
- Test: `tests/scan/altText.test.ts`, `tests/scan/pipeline.test.ts`, `tests/bench/metrics.test.ts`

**Interfaces:**
- Produces (`kinds.ts`; its only import is `RIDGE_ALT` from `./ridges.js`):
  - `export type CandidateKind = 'mound' | 'platform' | 'large' | 'ridge' | 'ring' | 'group'`
  - `export const PLATFORM_TITLE = 'Possible platform mound'`
  - `export const RING_ALT = 'Possible ring or enclosure'`
  - `export const GROUP_ALT = 'Group of rises'`
  - `export function kindOf(c: { kind?: CandidateKind | null; alt?: string | null }): CandidateKind`: `c.kind` when set; otherwise `'ridge'`, `'ring'` or `'group'` when `alt` is that kind's label; otherwise `'mound'`.
- Produces (`altText.ts`; `kind` is an optional last argument everywhere, so existing callers compile):
  - `titleFor(alt: string, kind?: CandidateKind): string`: mound and large `'Possible mound'`, platform `PLATFORM_TITLE`, ridge `RIDGE_ALT`, ring `RING_ALT`, group `GROUP_ALT`.
  - `measureLine(alt: string, sizeM: number, riseM: number, kind?: CandidateKind): string`: ridge `N m long · crest N m` (unchanged), ring `N m across · ditch N m`, group `N m across · tallest N m`, everything else `N m across · rise N m`.
  - `altLine(alt: string, kind?: CandidateKind): string`: unchanged for mounds and ridges; ring `'A ring of ditch or bank: it could be an earthwork enclosure, or a natural or modern ring.'`; group `'Several rises of different sizes close together: it could be a mound group, or natural knolls.'`
  - `lookAlikeText(alt: string, kind?: CandidateKind): string`: `''` for `'Unknown'` and for a ridge, ring or group (their label is their own name); otherwise `alt`.
- Produces: `ScanCandidate.kind: CandidateKind` (required); `Candidate.kind?: CandidateKind` in `src/state/store.ts`; `HuntCandidateRow.kind?: CandidateKind` in `src/hunt/scanTile.ts`.
- Produces (`bench/metrics.ts`): `export function backgroundByKind(areas: { kind: string; km2: number; candidates: { score: number; kind?: string }[] }[], minScore = 50): Record<string, number>`: possibilities per km2 at `minScore` or more in `background` areas, keyed by kind (`'mound'` when a saved candidate has none).

- [x] **Step 1: Record the baseline before any engine change.** (The `measure` command was added by D1, the score fixes, which record the `0.10.1` and `0.11.0` numbers in their PR; this milestone records its own baseline on `0.11.0` and wires `--no-rings` only.) Add a `measure` command to `bench/cli.ts`: it builds a fixed 2000 x 2000 synthetic grid (rolling ground from summed sines, 200 cosine domes from a small local function, nothing imported from `tests/`, no file input), runs `runPipeline` on it once with `maxCandidates: 400`, and prints the wall time in ms and `process.resourceUsage().maxRSS`. It takes `--no-rings` (passes `rings: false`; ignored until Task 11). Run `npm run bench -- measure` three times and note the middle time and the peak memory in the PR description as the `0.11.0` baseline. Where `bench/data/labels.json` exists, also run `npm run bench -- fetch` and `npm run bench -- run e0110`.
- [ ] **Step 2: Write the failing tests.**
  - `tests/scan/altText.test.ts`: `kindOf({ alt: RIDGE_ALT })` is `'ridge'`, `{ alt: RING_ALT }` is `'ring'`, `{ alt: GROUP_ALT }` is `'group'`, `{ alt: 'Pond dam' }` is `'mound'`, `{ kind: 'platform', alt: 'Unknown' }` is `'platform'`, `{ kind: null, alt: null }` is `'mound'`. `titleFor('House or well pad', 'platform')` is `'Possible platform mound'`; `titleFor(RING_ALT)` is `RING_ALT`; `titleFor(GROUP_ALT)` is `GROUP_ALT`; `titleFor('Unknown', 'large')` is `'Possible mound'`. `measureLine(RING_ALT, 76, 0.6)` is `'76 m across · ditch 0.6 m'`; `measureLine(GROUP_ALT, 250, 3)` is `'250 m across · tallest 3 m'`; `measureLine('Unknown', 49, 1.8, 'platform')` is `'49 m across · rise 1.8 m'`. `altLine(RING_ALT)` and `altLine(GROUP_ALT)` do not match `/Could also be/`. `lookAlikeText('Unknown')` and `lookAlikeText(RING_ALT)` are `''`; `lookAlikeText('Pond dam')` is `'Pond dam'`. Add `kind: 'ridge'` to the existing `sc` literal.
  - `tests/scan/pipeline.test.ts`: every candidate from the three-dome scan has `kind: 'mound'`; `toCandidates` passes `kind` through and titles a `kind: 'platform'` candidate `'Possible platform mound'`.
  - `tests/bench/metrics.test.ts`: two background areas of 1 km2 and 3 km2 holding two rings at 60 and one group at 40 give `{ ring: 0.5 }` at the default cut.
- [ ] **Step 3: Run them and see them fail.** `npx vitest run tests/scan/altText.test.ts tests/scan/pipeline.test.ts tests/bench/metrics.test.ts`
- [ ] **Step 4: Implement.** `runPipeline` sets `kind: 'mound'` on small rises, `'large'` on large rises and `'ridge'` on ridges. `toCandidates` copies `kind` and calls `titleFor(c.alt, c.kind)`. `scanTile` copies `kind` into the row. `dock.ts` and `candidateSheet.ts` pass `c.kind` to `measureLine` and `altLine`. `huntsPage.ts` (lines 163 to 164) and `findSheet.ts` (line 185) replace their `=== RIDGE_ALT` checks with `kindOf({ alt }) !== 'mound'`, so a saved ring or group gets its own title and size line. `bench/cli.ts` saves `kind` with each candidate and prints one line per kind from `backgroundByKind` under the summary. Add the `measure` command and the by-kind line to `docs/bench.md`.
- [ ] **Step 5: Run the suite.** `npm test` and `npx tsc --noEmit`: both clean.
- [ ] **Step 6: Commit.** `git commit -m "Candidates carry a kind; benchmark counts by kind and times a scan"`

### Task 2: Platform measures on a rise

**Files:**
- Modify: `src/scan/blobs.ts`
- Test: `tests/scan/blobs.test.ts`

**Interfaces:**
- Produces, new fields on `Blob`, all filled by `measure`:
  - `widthM: number`: extent across the main axis, in metres (`lengthM` is the extent along it).
  - `axisRad: number`: direction of the main axis in grid space, radians (x to the right, y down).
  - `topLengthM: number`, `topWidthM: number`: extent of the level top (the cells at 80% of peak or more) along and across the main axis, in metres.
  - `solidity: number`: `areaM2` over the area of `outline`, at most 1.
  - `clearSides: number`: 0 to 8. The top level is the mean ground height of the top cells. For each of eight directions (the main axis and every 45 degrees from it), walk from the centre to the first cell outside the footprint, then average the ground from `CLEAR_NEAR_M` to `CLEAR_FAR_M` beyond it. The side is clear when that average lies at least `CLEAR_SHARE` times `heightM` below the top level. A direction that leaves the grid before `CLEAR_NEAR_M` is not clear.
  - `export const CLEAR_NEAR_M = 2`, `CLEAR_FAR_M = 10`, `CLEAR_SHARE = 0.6`.

- [ ] **Step 1: Write the failing tests** (blobs come from `findBlobs(g, riseHeight(g))` as in the file's other tests):
  - `pad(flat(200, 200), 100, 100, 69, 27, 1.8)`: `lengthM` within 3 of 69, `widthM` within 3 of 27, `topLengthM > 55`, `topWidthM > 18`, `solidity > 0.9`, `clearSides` is 8, and `Math.abs(Math.sin(axisRad)) < 0.1`.
  - `dome(flat(), 100, 100, 15, 1.5)`: `clearSides` is 8, `solidity > 0.9`, `topLengthM < 0.6 * lengthM`.
  - A pad against a bank: `pad(flat(200, 200), 100, 100, 30, 30, 1.5)` with rows 0 to 81 raised by 2 m (a bank 3 m north of it): `clearSides <= 6`.
  - An L shape (`pad(..., 100, 80, 40, 12, 1.5)` and `pad(..., 86, 100, 12, 40, 1.5)` on one grid): `solidity < 0.8`.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/scan/blobs.test.ts`
- [ ] **Step 3: Implement in `measure`.** The main-axis frame (`ux`, `uy`, `a0..b1`) is already there. Membership for the walk is a `Set` of the rise's cells.
- [ ] **Step 4: Run.** `npx vitest run tests/scan` passes; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit.** `git commit -m "Measure a rise's level top, solidity and how many sides stand clear"`

### Task 3: The pad rule needs a reason

**Files:**
- Modify: `src/scan/context.ts`, `src/scan/score.ts`, `src/scan/large.ts`, `src/scan/pipeline.ts`
- Test: `tests/scan/score.test.ts`

**Interfaces:**
- Consumes: `Blob.clearSides` (Task 2).
- Produces (`context.ts`):
  - `export const PAD_RECT = 0.85`, `PAD_FLAT = 0.5`, `PAD_LOW_M = 1`, `PAD_MAX_CLEAR = 6`, `PAD_ROAD_REACH_M = 40`
  - `export const padShaped = (b: Blob): boolean` (`rectangularity > PAD_RECT && flatTop > PAD_FLAT`, today's test)
  - `export const PAD_UNSURE = 'Flat top and square sides: a platform mound and a modern pad look alike here, so check the aerial photo'`
  - `penalties` pushes `flat-pad` (weight 0.35, unchanged) only when `padShaped(b)` and one of these holds. The first that holds gives the note:
    1. the well check fired for this rise: `Flat top and square sides beside a state well record`
    2. a mapped road within `PAD_ROAD_REACH_M` of the rise's edge (distance from the centre less `diameterM / 2`): `Flat top and square sides, mapped road N m away` plus ` (name)` when it has one. The nearest-road search now runs for every pad-shaped rise, not only those under 15 m.
    3. `b.clearSides <= PAD_MAX_CLEAR`: `Flat top and square sides, set against a bank or cut into a slope`
    4. `b.heightM < PAD_LOW_M`: `Flat top and square sides, under 1 m high`
- Produces: `scoreBlob` and `scoreLarge` add `PAD_UNSURE` to the evidence when `padShaped(b)` and `pens` holds no `flat-pad`.
- Produces (`pipeline.ts`): the large pass's `penalties` call passes `roads`, so the road reason works there too.

- [ ] **Step 1: Write the failing tests** in `tests/scan/score.test.ts` (use its `judge` helper; for roads and wells call `penalties` directly):
  - Change the existing "a flat rectangular pad is flagged" to a 0.8 m pad; it stays flagged and its evidence matches `/under 1 m high/`.
  - `pad(flat(200, 200), 100, 100, 40, 30, 1.5)`: `kinds` does not contain `'flat-pad'`, `alt` is `'Unknown'`, evidence contains `PAD_UNSURE`.
  - The same pad with rows 0 to 81 raised by 2 m: `'flat-pad'`, evidence matches `/against a bank/`.
  - The same pad on level ground with roads `[{ name: 'Test Rd', line: [[0, 55], [200, 55]] }]` (25 m south of its edge in the grid's UTM): `'flat-pad'`, evidence matches `/mapped road \d+ m away \(Test Rd\)/`.
  - The same pad with a `WellUtm` at its centre: both `'mapped-well'` and `'flat-pad'`, evidence matches `/beside a state well record/`.
  - `runPipeline(pad(flat(400, 400), 200, 200, 61, 61, 5), { minScore: 0 })`: the candidate at the centre has `alt` other than `'House or well pad'` and evidence containing `PAD_UNSURE`.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/scan/score.test.ts`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `npm test` and `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit.** `git commit -m "The pad rule needs a reason: a road, a well, a bank or a low rise"`

### Task 4: Platform class

**Files:**
- Create: `src/scan/platform.ts`
- Modify: `src/scan/template.ts` (export `ncc` and `detrend`), `src/scan/score.ts`, `src/scan/pipeline.ts`
- Test: `tests/scan/platform.test.ts`

**Interfaces:**
- Consumes: `Blob` fields from Task 2, `flankSlope(g, rise, b)` from `large.ts`, `kind` from Task 1.
- Produces (`platform.ts`):
  - `export const PLATFORM_MIN_TOP = 0.3`, `PLATFORM_MIN_RISE_M = 1`, `PLATFORM_MIN_SLOPE = 0.15`, `PLATFORM_MIN_CLEAR = 7`, `PLATFORM_MIN_SOLIDITY = 0.85`
  - `export function platformSlope(g: Grid, rise: Float32Array, b: Blob): number | null`: the side slope when the rise is a platform (`flatTop >= PLATFORM_MIN_TOP`, `heightM >= PLATFORM_MIN_RISE_M`, `clearSides >= PLATFORM_MIN_CLEAR`, `solidity >= PLATFORM_MIN_SOLIDITY`, then `flankSlope >= PLATFORM_MIN_SLOPE`), otherwise `null`. The slope is computed only after the four cheap checks pass.
  - `export function platformMatch(g: Grid, b: Blob): number`: as `domeMatch`, but the template is a flat-topped block on the rise's own axes. With `a` and `c` the offsets along and across `axisRad` in cells, `L = lengthM / 2 / cell`, `W = widthM / 2 / cell` and `s = Math.max(2, 0.3 * Math.min(L, W))`, the template is `clamp(Math.min(L - |a|, W - |c|) / s, 0, 1)` over every cell within `1.4 * L` of the centre. The plane is removed where the template is 0 and the result is `Math.max(0, ncc(...))`.
- Produces (`score.ts`): `scoreBlob(b, persistence, match, pens, sideSlope?: number)`. With `sideSlope` given, the roundness part uses `b.solidity`, and the "Dome match" and "Roundness" evidence lines are replaced by `Flat-top match N%`, `Footprint A by B m` (`lengthM`, `widthM`), `Flat top about A by B m` (`topLengthM`, `topWidthM`) and `Sides N% slope, clear on K of 8 sides`. `components.roundness` holds the solidity.
- Produces (`pipeline.ts`): in the small loop a rise for which `platformSlope` is not `null` is scored with `platformMatch`, passes that slope as `sideSlope`, and gets `kind: 'platform'`. In the large loop it gets `kind: 'platform'` and the `Flat top about A by B m` line; `scoreLarge` is not changed.

- [ ] **Step 1: Write the failing tests** in `tests/scan/platform.test.ts`:
  - `platformSlope` is at least 0.15 for `pad(flat(300, 300), 150, 150, 69, 27, 1.8)`; `null` for `dome(flat(), 100, 100, 15, 1.5)`, for a 0.8 m pad, and for the pad against a bank from Task 2.
  - `platformMatch` on the 69 by 27 pad is at least 0.85 and higher than `domeMatch` on the same rise.
  - `runPipeline` on the 69 by 27 by 1.8 m pad: the candidate at the centre has `kind: 'platform'`, `score >= 70`, `alt: 'Unknown'`, an evidence line starting `Flat top about`, and no line matching `/Dome match|Roundness/`.
  - `runPipeline(pad(flat(400, 400), 200, 200, 61, 61, 5))`: the candidate at the centre has `kind: 'platform'`, `score >= 65` and `alt` other than `'House or well pad'`.
  - The same oblong pad on `tilted(300, 300)` is still `kind: 'platform'`.
  - A round dome keeps `kind: 'mound'` and its "Dome match" line.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/scan/platform.test.ts`
- [ ] **Step 3: Implement.** A flat top reads no relief at its centre at the small scales, so a wide platform may be "seen at 1 of 3 scales". If the oblong platform cannot reach 70 for that reason, count a scale as seen for a platform when the highest relief over its footprint passes `PERSIST_M`, and leave the weights alone.
- [ ] **Step 4: Run.** `npm test` and `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit.** `git commit -m "Platform mounds: flat-top match and their own kind"`

### Task 5: Connector and report text, then close milestone 1

**Files:**
- Modify: `mcp/review.ts`, `mcp/report.ts`, `mcp/surveyTools.ts`, `mcp/report/data.ts`, `mcp/report/page.ts`, `mcp/report/showcase.ts`, `mcp/report/showcasePage.ts`, `mcp/live/snapshot.ts`, `mcp/live/page.ts`, `src/scan/pipeline.ts` (`ENGINE_VERSION`), `docs/mcp.md`, `docs/ROADMAP.md`
- Test: `tests/mcp/library.test.ts`, `tests/mcp/tools.test.ts`, `tests/mcp/surveyTools.test.ts`, `tests/mcp/reportData.test.ts`, `tests/mcp/reportPage.test.ts`, `tests/mcp/showcase.test.ts`, `tests/mcp/livePage.test.ts`

**Interfaces:**
- Consumes: `kindOf`, `titleFor`, `measureLine`, `lookAlikeText` (Task 1). `JobCandidate` already carries `kind` through `HuntCandidateRow`.
- Produces: `ReviewCandidate.kind?: CandidateKind`; `PickSummary.kind: CandidateKind` (`kindOf(c)`); `LiveCandidate.kind?: CandidateKind`.

- [ ] **Step 1: Write the failing tests** (follow each file's existing fixtures):
  - The review file keeps a candidate's `kind`.
  - A text line for a ring (`alt: RING_ALT`) from `mcp/report.ts` and `mcp/surveyTools.ts` starts its description with `Possible ring or enclosure`, uses `measureLine` for its size, and does not contain `look-alike: Possible ring`. A line for a mound with a look-alike still reads `look-alike: Pond dam`; with none it reads `look-alike: none`.
  - `PickSummary.kind` is `'platform'` for a platform and `'mound'` for a saved candidate with no kind.
  - The report page has a `KIND` select beside `LOOK-ALIKE`, listing only the kinds present (Mound, Platform, Large rise, Ridge, Ring, Group), and filtering on it hides the other picks. A non-mound pick's row shows its title.
  - The showcase's doubt line is empty for a ring, group or ridge (no "Flagged as a possible possible ring").
  - The live page's `lookAlike` gives `''` for the ring, group and ridge labels.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/mcp`
- [ ] **Step 3: Implement.** Every place that words `alt` as a look-alike goes through `lookAlikeText`. The pages are plain strings of script, so the three own-name labels are passed in with the page data.
- [ ] **Step 4: Bump and document.** `ENGINE_VERSION = '0.12.0'`. Add a "Since engine 0.12.0" line to the engine notes in `docs/mcp.md` (platform kind; the pad rule's four reasons). In `docs/ROADMAP.md`, under "Oklahoma shapes", replace "Not built yet" with the milestone 1 entry in the house form (what changed, on the benchmark, the cost, not done), with the final constants.
- [ ] **Step 5: Benchmark and time.** `npm run bench -- run e0110`, `npm run bench -- compare e0101 e0110`, `npm run bench -- measure`. Check the gate and the 1.25 times limit. If background at 70+ rose, list the rises that gained (the saved runs hold each candidate's `alt` and `kind`) and narrow the rule that let them in before anything else.
- [ ] **Step 6: Suite, commit, PR.** `npm test`, `npx tsc --noEmit`, `npm run mcp:build`. `git commit -m "Engine 0.12.0: platform mounds and a pad rule that needs a reason"`. Open the PR with both benchmark tables and the measure numbers. Do not merge.

---

## Milestone 2: sameness and groups (engine 0.13.0)

### Task 6: Sameness over 300 m

**Files:**
- Modify: `src/scan/context.ts`
- Test: `tests/scan/score.test.ts`

**Interfaces:**
- Produces (`context.ts`): `export const ALIKE_RADIUS_M = 300`, `ALIKE_SHARE = 0.35`, `ALIKE_MIN = 6`, `ALIKE_FULL = 12`, `ALIKE_MAX_DIAM_M = 30`. In `penalties`, for a rise up to `ALIKE_MAX_DIAM_M` across, `alike` counts the `field` rises within `ALIKE_RADIUS_M` whose `diameterM` and `heightM` are each within `ALIKE_SHARE` of the rise's own, leaving out any whose centre lies inside the rise's own radius (the rise itself). From `ALIKE_MIN` the weight is `Math.min(0.4, 0.25 + 0.025 * (alike - ALIKE_MIN))`. The `mima-field` weight is the largest of the twin, crowd and alike weights; when alike is the largest the note is `N similar rises within 300 m`.

- [ ] **Step 1: Write the failing tests:**
  - `runPipeline(bumpField(flat(600, 600), 60, 60, 6, 90, 8, 1.2), { minScore: 0 })`: every candidate has `alt: 'Pimple mound field'`, `score < 60` and an evidence line matching `/similar rises within 300 m/`.
  - Seven domes of radii 6, 8, 10, 12, 15, 20 and 25 with heights 0.8, 1, 1.2, 1.5, 2, 2.5 and 3 inside 300 m: none has `mima-field`.
  - Five alike 1.2 m domes 90 m apart: none has `mima-field` (under `ALIKE_MIN`).
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/scan/score.test.ts`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Benchmark now, before building on it.** `npm run bench -- run alike` and `npm run bench -- compare e0110 alike`. If any labelled mound drops below 50 or below 70: try `ALIKE_MIN = 8` with `ALIKE_SHARE = 0.25`, run again; if a labelled mound still drops, take the alike rule and its three tests out of this PR, keep the constants out of the code, and record it in the ROADMAP entry under "Tried, not shipped" with both tables. Spec goal 3's second half is then unmet; say so in the PR.
- [ ] **Step 5: Commit.** `git commit -m "Pimple field check: many alike within 300 m"` (or no commit when it was taken out).

### Task 7: Group finder

**Files:**
- Create: `src/scan/groups.ts`
- Test: `tests/scan/groups.test.ts`

**Interfaces:**
- Consumes: `GROUP_ALT` from `kinds.ts`.
- Produces (`groups.ts`, no grid, no imports beyond `kinds.js`):
  - `export interface GroupMember { x: number; y: number; diameterM: number; heightM: number; footM: number; score: number; outline: [number, number][] }` (`footM` is the lowest ground in the footprint).
  - `export interface Group { x: number; y: number; members: number[]; spanM: number; tallestM: number; largestM: number; smallestM: number; plazaM: number; anchor: number; outline: [number, number][] }` (`members` and `anchor` index the input array).
  - `export const GROUP_LINK_M = 150`, `GROUP_MIN = 3`, `GROUP_MAX = 15`, `GROUP_MAX_SPAN_M = 400`, `GROUP_SIZE_RATIO = 1.6`, `GROUP_HEIGHT_SPREAD = 0.4`, `GROUP_ANCHOR_DIAM_M = 25`, `GROUP_ANCHOR_RISE_M = 1`, `GROUP_LEVEL_M = 3`, `GROUP_MIN_PLAZA_M = 40`, `GROUP_MAX_SCORE = 75`, `MAX_GROUPS = 3`
  - `export function findGroups(members: GroupMember[]): Group[]`, best score first, at most `MAX_GROUPS`. The rules, in order:
    1. Overlap: two members overlap when their centres are closer than the larger one's radius. The larger is dropped (a joined footprint and its parts).
    2. Link centres `GROUP_LINK_M` or less apart; a cluster is every member joined through links.
    3. Keep a cluster of `GROUP_MIN` to `GROUP_MAX` members whose span (the greatest centre distance between two members plus both radii) is `GROUP_MAX_SPAN_M` or less.
    4. Sizes differ: the largest diameter is at least `GROUP_SIZE_RATIO` times the median diameter, or `(tallest - lowest) / tallest >= GROUP_HEIGHT_SPREAD`.
    5. Anchor: a member at least `GROUP_ANCHOR_DIAM_M` across and `GROUP_ANCHOR_RISE_M` high; `anchor` is the highest-scoring one.
    6. Level: the members' `footM` values lie within `GROUP_LEVEL_M` of each other.
    7. `plazaM`: on a 5 m lattice inside the convex hull of the member centres, the greatest distance to the nearest member's edge, doubled; 0 when under `GROUP_MIN_PLAZA_M`.
    8. `x`, `y` are the mean of the centres; `outline` is the convex hull of every member's outline points.
  - `export function scoreGroup(gr: Group, members: GroupMember[]): { score: number; evidence: string[]; alt: string }`. With `n` members: `count = clamp((n - 2) / 4)`, `variety = clamp(Math.max((largestM / median - 1) / 1.5, heightSpread))`, `anchor = members[gr.anchor].score / 100`, `plaza = clamp(plazaM / 80)`; raw `= Math.round(100 * (0.3 * count + 0.25 * variety + 0.25 * anchor + 0.2 * plaza))`, held at `GROUP_MAX_SCORE`. Evidence: `N rises within S m`; `Different sizes: largest A m across, smallest B m`; `Tallest rises H m`; `Open space about P m across between them` when `plazaM > 0`; `'Several rises of different sizes on one level can be a mound group or natural knolls; it is not a confirmed site'`; and `Score held at 75: the group check is new` when held. `alt` is `GROUP_ALT`.

- [ ] **Step 1: Write the failing tests** with hand-made members (a local helper `m(x, y, d, h, score = 60, foot = 100)` whose outline is a square of side `d`):
  - Seven members in a horseshoe about 250 m across, diameters 50, 28, 20, 16, 24, 18 and 14, heights 3 down to 0.8: one group of 7; `anchor` is the 50 m member; `plazaM >= 40`; `spanM <= 400`.
  - Three alike (15 m, 1 m) 60 m apart: `[]`. Seven with no member 25 m across: `[]`. The horseshoe with one member's foot 6 m higher: `[]`.
  - Twenty mixed members all linked: `[]`.
  - A joined footprint and its parts: a 55 m member, two 20 m, 1 m high members inside its radius and one 30 m, 2 m high member 100 m away give one group of 3 that leaves the 55 m member out.
  - Four separate clusters, each a valid group: three are returned, the best three by score.
  - `scoreGroup` never exceeds 75 and adds the held line when the raw score would.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/scan/groups.test.ts`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** The file passes; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit.** `git commit -m "Group finder: mixed sizes on one level round an anchor"`

### Task 8: Groups in the scan, then close milestone 2

**Files:**
- Modify: `src/scan/pipeline.ts`, `docs/mcp.md`, `docs/ROADMAP.md`
- Test: `tests/scan/groupsPipeline.test.ts`

**Interfaces:**
- Consumes: `findGroups`, `scoreGroup`, `GroupMember` (Task 7); `kind` (Task 1).
- Produces: in `runPipeline`, a `GroupMember` for every small and large rise that is whole, not claimed by a ridge, and carries no penalty of kind `pond`, `mapped-well`, `roadside`, `hollow`, `rough-ground` or `mima-field`. `footM` is the lowest `g.data` over the rise's cells; `score` is the rise's own score before the list cut. Each group at `minScore` or more becomes a candidate `{ x, y, outline, score, heightM: tallestM, diameterM: spanM, evidence, alt: GROUP_ALT, recorded, kind: 'group' }`, where `recorded` is a known point within its radius plus half the span. Every listed member gains the evidence line `Part of a group of N rises of different sizes`; its score is untouched. Groups join the final list after the ridges.

- [ ] **Step 1: Write the failing tests:**
  - Seven domes on `flat(500, 500)` in a horseshoe of radius 110 about the centre, radii 25, 14, 10, 8, 12, 9 and 7 with heights 3, 1.5, 1, 0.8, 1.2, 1 and 0.8: exactly one candidate of kind `'group'`, with `score <= 75`; at least five `'mound'` candidates carry the `Part of a group` line; the largest dome's score equals its score in a scan of that dome alone on the same grid size.
  - `bumpField(flat(300, 300), 60, 60, 6, 30, 6, 0.6)` with `minScore: 0`: no group, and every candidate still has `alt: 'Pimple mound field'`. `bumpField(flat(600, 600), 60, 60, 6, 90, 8, 1.2)`: no group. Three alike domes: no group.
  - `loadFixture('river-bank')`: no group.
  - A group near a known point is `recorded`.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/scan/groupsPipeline.test.ts`
- [ ] **Step 3: Implement.** Keep the small and large loops' scoring in one local function each so their results can be collected before the list is cut.
- [ ] **Step 4: Bump and document.** `ENGINE_VERSION = '0.13.0'`; a "Since engine 0.13.0" line in `docs/mcp.md`; the milestone 2 entry in `docs/ROADMAP.md`.
- [ ] **Step 5: Benchmark and time.** `npm run bench -- run e0120`, compare with `e0110` and `e0101`, `npm run bench -- measure`. The by-kind line must show groups under 0.05 per km2 on background. If it does not, raise `GROUP_ANCHOR_RISE_M` or `GROUP_MIN` before touching anything else, and look at what the background groups are made of.
- [ ] **Step 6: Suite, commit, PR.** `npm test`, `npx tsc --noEmit`, `npm run mcp:build`. `git commit -m "Engine 0.13.0: mound groups"`. Open the PR with the tables. Do not merge.

---

## Milestone 3: rings (engine 0.14.0)

### Task 9: Shared ribbon tracer

**Files:**
- Create: `src/scan/ribbons.ts`
- Modify: `src/scan/ridges.ts`, `tests/scan/synth.ts`
- Test: `tests/scan/ribbons.test.ts`; `tests/scan/ridges.test.ts` and `tests/scan/effigy.test.ts` unchanged and green

**Interfaces:**
- Produces (`ribbons.ts`): `blur`, `groups`, `longestPath` and `sample`, moved from `ridges.ts` with their bodies unchanged and exported; and `export function curveMasks(g: Grid, sigmaM: number, minCurvature: number, alongShare: number): { crest: Uint8Array; trough: Uint8Array }`. `crest` is today's `crestMask` test. `trough` is the same test on the surface turned upside down. The blurred surface is made once and dropped before the function returns.
- Produces (`ridges.ts`): `findRidges` uses `curveMasks(g, RIDGE_SIGMA_M, RIDGE_CURVATURE, RIDGE_ALONG_SHARE).crest`. No constant and no result changes.
- Produces (`tests/scan/synth.ts`): `export const arc = (cx: number, cy: number, radiusM: number, fromDeg: number, toDeg: number): [number, number][]`, points one degree apart in cells. A ditch is `ridgeAlong(g, arc(...), widthM, -depthM)`.

- [ ] **Step 1: Write the failing tests** in `tests/scan/ribbons.test.ts`: for a straight ditch `ridgeAlong(flat(300, 200), [[40, 100], [260, 100]], 7, -0.6)` (cleaned with `smooth3(fillNoData(g))`), `curveMasks(g, 1.5, 0.06, 0.4)` has trough cells within 2 m of the line along at least 80% of its length and no crest cell within 2 m of it; the same line as a ridge gives the reverse.
- [ ] **Step 2: Run and see it fail.** `npx vitest run tests/scan/ribbons.test.ts`
- [ ] **Step 3: Move the code and implement `curveMasks`.**
- [ ] **Step 4: Run.** `npx vitest run tests/scan` passes with the ridge and effigy tests untouched; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit.** `git commit -m "Lift ribbon tracing out of the ridge pass; trace troughs too"`

### Task 10: Ring finder

**Files:**
- Create: `src/scan/rings.ts`
- Test: `tests/scan/rings.test.ts`

**Interfaces:**
- Consumes: `curveMasks`, `groups` (Task 9); `RING_ALT` (Task 1); `RoadUtm`, `distanceToLine` from `roads.ts`; `CHANNEL_M2` from `context.ts`; `RIDGE_ROAD_REACH_M`, `RIDGE_WATER_REACH_M` from `ridges.ts`.
- Produces (`rings.ts`):
  - Constants: `RING_SIGMA_M = 2`, `RING_CURVATURE = 0.03`, `RING_MIN_CELLS = 60`, `RING_MIN_RADIUS_M = 20`, `RING_MAX_RADIUS_M = 85`, `RING_MISFIT_M = 2`, `RING_MISFIT_SHARE = 0.05`, `RING_BAND_M = 2`, `RING_SEED_ARC = 0.25`, `RING_MIN_COVER = 0.55`, `RING_MIN_DEPTH_M = 0.25`, `RING_SAME_CENTRE_M = 8`, `RING_ROAD_SHARE = 0.5`, `RING_WATER_SHARE = 0.5`, `RING_WATER_INSIDE = 0.05`, `RING_CHANNEL_SHARE = 0.3`, `RING_SUNK_M = 0.5`, `RING_MAX_SCORE = 75`, `MAX_RINGS = 5`.
  - `export interface Ring { cx: number; cy: number; radiusM: number; coverage: number; misfitM: number; depthM: number; widthM: number; bank: boolean; rings: number; outline: [number, number][] }` (UTM; `radiusM` is the outermost circle's; `outline` is 48 points on it).
  - `export function fitCircle(pts: [number, number][]): { cx: number; cy: number; r: number; rms: number } | null`: algebraic least squares; `null` for fewer than 3 points or points in a line.
  - `export interface RingContext { roads?: RoadUtm[]; openWater?: () => Uint8Array; flow?: Float32Array }`
  - `export function findRings(g: Grid, ctx: RingContext = {}): Ring[]`, best first, at most `MAX_RINGS`.
  - `export function scoreRing(r: Ring, centreRise = false): { score: number; evidence: string[]; alt: string }`
  - `export function onRing(x: number, y: number, r: Ring, reachM: number): boolean`: within `reachM` of the circle's line.
- `findRings`, in order:
  1. `curveMasks(g, RING_SIGMA_M, RING_CURVATURE, RIDGE_ALONG_SHARE)`; the trough groups of `RING_MIN_CELLS` or more are the ribbons.
  2. Seed: `fitCircle` on a ribbon's cells (thinned to at most 2,000). Keep it when `r` is `RING_MIN_RADIUS_M` to `RING_MAX_RADIUS_M`, `rms <= Math.max(RING_MISFIT_M, RING_MISFIT_SHARE * r)`, and the ribbon's own cells span at least `RING_SEED_ARC` of the circle.
  3. Coverage: step round the seed circle 1 m at a time; a step is on when a trough cell lies within `RING_BAND_M` of it. `coverage` is the share of steps that are on, so pieces of a broken ditch add up whichever ribbon they belong to. Keep `coverage >= RING_MIN_COVER`. Seeds whose centres and radii are both within 6 m are one circle; the best coverage is kept.
  4. Depth: over the on steps, the middle value of (mean ground 6 to 8 m either side of the line) less (lowest ground within 2 m of it). Keep `depthM >= RING_MIN_DEPTH_M`. `widthM` is the trough cells within 6 m of the line over the covered length.
  5. Drop a look-alike: a mapped road within `RIDGE_ROAD_REACH_M` of `RING_ROAD_SHARE` or more of the on steps; open water within `RIDGE_WATER_REACH_M` of `RING_WATER_SHARE` or more of them, or covering `RING_WATER_INSIDE` or more of the disc inside 0.8 of the radius (`openWater` is asked for at most once, and only for a ring that passed everything before it); `flow >= CHANNEL_M2` within 2 m of `RING_CHANNEL_SHARE` or more of the on steps; mean ground inside 0.6 of the radius more than `RING_SUNK_M` below the mean ground at 1.2 to 1.4 of it.
  6. `bank`: crest cells cover at least 40% of a circle 3 to 8 m inside the line (the best of those offsets).
  7. Circles whose centres are within `RING_SAME_CENTRE_M` become one `Ring` with `rings` set to how many, taking the outermost radius and the best coverage.
- `scoreRing`: `cover = clamp((coverage - 0.4) / 0.4)`, `depth = clamp((depthM - 0.25) / 0.5)`, `fit = clamp(1 - misfitM / Math.max(2, 0.05 * radiusM))`, `support = (bank ? 0.5 : 0) + (centreRise ? 0.25 : 0) + (rings > 1 ? 0.25 : 0)`; raw `= Math.round(100 * (0.35 * cover + 0.25 * depth + 0.2 * fit + 0.2 * support))`, held at `RING_MAX_SCORE`. Evidence: `Ring about D m across`; `Ditch about W m wide and H m deep, seen round P% of the circle`; `Bank inside the ditch`; `N rings sharing one centre`; `Low rise at the centre`; `'A ring of ditch or bank can be an earthwork enclosure, a natural feature or a modern one; it is not a confirmed site'`; `Score held at 75: the ring check is new` when held. `alt` is `RING_ALT`.

- [ ] **Step 1: Write the failing tests** (grids cleaned with `smooth3(fillNoData(g))`; in `flat()` grids UTM x is the column and UTM y is `h` minus the row):
  - `fitCircle(arc(150, 150, 38, 0, 200))` gives the centre and radius within 0.5; three points in a line give `null`.
  - U ring, 76 m: `ridgeAlong(flat(300, 300), arc(150, 150, 38, -35, 215), 7, -0.6)` gives one ring, radius within 3 of 38, coverage between 0.55 and 0.85, `depthM >= 0.3`.
  - Circle, 50 m, on `flat(300, 300)` about (150, 150): radius 25, ditch 5 m wide and 0.5 m deep, all the way round: one ring, radius within 3 of 25, coverage at least 0.9.
  - Four rings 8 m apart on `flat(400, 400)` (radii 60, 52, 44, 36; 5 m wide; 0.5 m deep): one ring with `rings === 4` and radius within 3 of 60.
  - Wide hollow ring, 120 m: radius 60, ditch 9 m wide and 0.5 m deep: one ring. This test settles the scale: if it fails at `RING_SIGMA_M = 2`, raise the sigma (and lower `RING_CURVATURE` with it) until it passes with the negatives below still passing, and write the reason beside the constant.
  - The U ring with `ridgeAlong(g, arc(150, 150, 31, -35, 215), 6, 0.4)` added: `bank` is true.
  - Negatives, each `[]`: `ridgeAlong(flat(400, 260), meander(40, 130, 4, 30), 7, -0.6)` (half-circle bends); the U ring with `openWater` returning a mask of every cell within 10 m of its line; the 50 m circle with `openWater` returning a disc of radius 20 at its centre; the 50 m circle with a road along its line; the 50 m circle with `flow` at `CHANNEL_M2` along its line; the 50 m circle with `dome(g, 150, 150, 30, -1.5)` (a basin); six terrace ridges, `arc(150, 420, 200 + 20 * k, 250, 290)` for `k` 0 to 5, 6 m wide and 0.5 m high; a full ring of radius 12 (under 40 m across); a flat field; a field of 20 domes.
  - Ring at the edge: the 50 m circle centred 20 m from the grid's edge does not throw, and any ring returned has a radius within 3 of 25.
  - Fixtures: `findRings` on the cleaned `river-bank`, `spiro`, `serpent` and `man-mound` grids gives `[]`. If one gives a ring, look at where it is and what it is before changing a constant, and tell Colin what it was.
  - `scoreRing` for a full, deep ring with a bank is at most 75 with the held line; its `alt` is `RING_ALT`.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/scan/rings.test.ts`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** The file passes; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit.** `git commit -m "Ring finder: ditch ribbons fitted to a circle"`

### Task 11: Rings in the scan

**Files:**
- Modify: `src/scan/pipeline.ts`, `src/scan/blobs.ts`, `bench/cli.ts`
- Test: `tests/scan/ringsPipeline.test.ts`, `tests/scan/blobs.test.ts`, `tests/scan/effigy.test.ts`

**Interfaces:**
- Consumes: `findRings`, `scoreRing`, `onRing`, `Ring` (Task 10); groups (Task 8).
- Produces (`blobs.ts`): `export function risesAbove(g: Grid, rise: Float32Array, base: number, inside: (i: number) => boolean, minHeightM = 0.3, minDiamM = MIN_DIAM_M, maxDiamM = MAX_DIAM_M): Blob[]`: the connected cells with `inside(i)` and `rise[i] > base + EDGE_M`, kept when the peak stands `minHeightM` above `base` and the size fits, measured from `base` as `splitBlobs` measures a part from its saddle (`baseM = base`).
- Produces (`pipeline.ts`):
  - `PipelineOptions.rings?: boolean`, default true. `export const RING_CLAIM_M = 6`.
  - The flow grid is built before the rings. `findRings(g, { roads, openWater, flow })` shares one cached water mask with the ridge pass.
  - A rise is part of a ring, and is neither listed nor a group member, when `onRing(b.cx, b.cy, r, RING_CLAIM_M + b.diameterM / 4)`, or when it is the ring's inside: its centre within 0.25 of the radius from the ring's centre and its `diameterM` between 0.7 and 1.1 times the ring's diameter.
  - When a ring's inside was claimed, `risesAbove(g, rise, base, inside)` runs with `base` the middle `rise` value within 0.8 of the radius and `inside` that same disc. Its rises are scored as small rises.
  - A small rise whose centre is within 0.25 of the radius from a ring's centre gets the evidence line `Inside a ring`, and that ring is scored with `centreRise = true`.
  - Each ring at `minScore` or more becomes `{ x: cx, y: cy, outline, score, heightM: depthM, diameterM: 2 * radiusM, evidence, alt: RING_ALT, recorded, kind: 'ring' }`, where `recorded` is a known point within its radius plus the ring's radius of the centre. Rings join the final list with the ridges.
- Produces (`bench/cli.ts`): `measure --no-rings` passes `rings: false`.

- [ ] **Step 1: Write the failing tests:**
  - `risesAbove` on a 0.5 m raised disc of radius 25 with `dome(g, 100, 100, 9, 0.8)` on it, `base` 0.5 and `inside` the disc: one rise, under 25 m across, `heightM` within 0.15 of 0.8.
  - U ring through `runPipeline`: exactly one candidate of kind `'ring'`, `diameterM` within 6 of 76, `toCandidates` titles it `RING_ALT`; no `'mound'` candidate lies within 6 m of the ring's line.
  - Council circle: `ridgeAlong(flat(300, 300), arc(150, 150, 27.5, 0, 360), 6, -0.5)` plus `dome(g, 150, 150, 9, 0.8)`: one `'ring'` whose evidence holds `Low rise at the centre`; one `'mound'` within 5 m of the centre, under 25 m across, with `Inside a ring`; no `'mound'` or `'large'` candidate over 40 m across.
  - The U ring with `rings: false`: no `'ring'` candidate.
  - `tests/scan/effigy.test.ts`: the Serpent scan still has exactly one `'ridge'` and no `'ring'`. Spiro, river-bank and man-mound scans have no `'ring'`.
  - A ring near a known point is `recorded`.
- [ ] **Step 2: Run and see them fail.** `npx vitest run tests/scan/ringsPipeline.test.ts tests/scan/blobs.test.ts tests/scan/effigy.test.ts`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** `npm test` and `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit.** `git commit -m "Rings in the scan: claims, the rise inside a ring, and the list"`

### Task 12: Phone memory, benchmark and close milestone 3

**Files:**
- Modify: `src/scan/pipeline.ts` (`ENGINE_VERSION`), `src/scan/worker.ts` (only if the memory rule says so), `docs/mcp.md`, `docs/ROADMAP.md`
- Test: `tests/scan/worker.test.ts` (only if the worker changes)

- [ ] **Step 1: Measure.** Run `npm run bench -- measure` and `npm run bench -- measure --no-rings` three times each, in separate processes. Note the middle time and peak memory of both.
- [ ] **Step 2: Apply the memory rule.** If peak memory with rings is more than 15 MB above the run without, `src/scan/worker.ts` passes `rings: false` to `runPipeline` for the on-screen scan (with a test that it does), and the ROADMAP entry says rings run in hunts and on the Mac only. `src/hunt/scanTile.ts` always keeps rings. If the time with rings is over 1.25 times the `0.11.0` baseline, find the cost (most likely the circle fit over too many seeds) and cut it; do not ship over the limit.
- [ ] **Step 3: Bump and document.** `ENGINE_VERSION = '0.14.0'`; a "Since engine 0.14.0" line in `docs/mcp.md`; the milestone 3 entry in `docs/ROADMAP.md`, with the final constants, what the wide-ring test decided about the scale, and the list from the spec's "What this does not solve".
- [ ] **Step 4: Benchmark.** `npm run bench -- run e0130`, compare with `e0120` and `e0101`. The by-kind line must show rings under 0.1 per km2 on background, and the whole gate must hold against `e0101`. For every ring on background, note what it is (the saved run has its position on the Mac only) and tighten the matching look-alike drop.
- [ ] **Step 5: Real rings, on the Mac only, with Colin.** The spec leaves the choice of public ring earthworks for the Mac's labels file to the builder, each with its public status confirmed. Ask Colin before adding any area; nothing about them goes in git. Deer Creek stays out unless Colin obtains its location himself.
- [ ] **Step 6: Suite, commit, PR.** `npm test`, `npx tsc --noEmit`, `npm run mcp:build`. `git commit -m "Engine 0.14.0: ring earthworks"`. Open the PR with the tables and the measure numbers. Do not merge.
