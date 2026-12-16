# Score fixes (D1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix four faults the engine review of 2026-12-15 found in the small-rise score: rises listed twice, "seen at scales" that favours small rises, heights lost on slopes, and a height penalty that starts at 4 m.

**Architecture:** One engine version (`0.11.0`), one PR, a commit per fix. Two new pure modules: `src/scan/dedupe.ts` (same-rise test on sorted footprint cells) and `src/scan/scales.ts` (integral image, core cells, scale-tied relief, plane height). `runPipeline` wires them in; the large pass and the ridge pass keep their own scores.

**Tech Stack:** TypeScript 5.9, Vitest 5, no new dependencies. Engine code in `src/scan/`, shared by the phone worker, `api/hunt-work` and the Mac connector.

**Spec:** `docs/superpowers/specs/2026-12-15-score-fixes-design.md` (approved by Colin on 2026-12-15, Decisions section).

## Global Constraints

- **Version and order:** engine `0.11.0`, before the Oklahoma shapes milestones (now `0.12.0` to `0.14.0`). Merge only when Colin says so.
- **Benchmark gate (against the `0.10.1` run):** no labelled mound loses its 50+ or 70+ standing; background at 70+ rises by no more than 0.2 per km2; no duplicate pairs remain; labelled mounds 45 to 60 m across seen at 3 of 3 rise to at least 50%; the background share at 3 of 3 under 10 m falls. The labels are on Colin's Mac (`bench/data/`, git-ignored). A session without them opens the PR as a draft and says the benchmark is still to run.
- **If background at 70+ rises past the gate,** raise the bar for rises found only by the detrended trace; do not drop the trace (Decision 3).
- **Time and memory:** `npm run bench -- measure` stays within 1.25 times its `0.10.1` time. No new full-size `Float32Array` or `Float64Array` outlives the pass that makes it.
- **No positions in git:** synthetic ground from `tests/scan/synth.ts` only. No coordinates or place names in docs, tests or commit messages.
- **Tests first.** `npm test` green, `npm run lint` and `npx tsc --noEmit -p .` clean before every commit. Author `Colin Kline <colin.ikline@gmail.com>`.

## File Structure

| File | Role |
| --- | --- |
| `bench/cli.ts` | `measure` command: fixed synthetic grid, wall time and peak memory |
| `src/scan/dedupe.ts` (new) | `sameRise`, `dropDuplicates` |
| `src/scan/scales.ts` (new) | `integralImage`, `boxMean`, `coreCells`, `scalesSeen`, `planeHeight` |
| `src/scan/pipeline.ts` | wires the four fixes in; `ENGINE_VERSION = '0.11.0'` |
| `src/scan/score.ts` | `heightFit` to 8 m |
| `docs/mcp.md`, `docs/ROADMAP.md`, `docs/HANDOFF-2026-12-15.md` | notes |

---

### Task 1: Baseline

- [x] **Step 1:** Add `npm run bench -- measure` to `bench/cli.ts`: a fixed 2000 x 2000 grid (summed-sine rolling ground and 200 cosine domes from a local function, nothing from `tests/`), one `runPipeline` with `maxCandidates: 400`, printing wall ms and `process.resourceUsage().maxRSS`. It accepts `--no-rings` and ignores it until rings exist.
- [x] **Step 2:** Run it three times on `0.10.1` (4456 ms middle, 354 MB peak); record the middle time and the peak memory for the PR.

### Task 2: Remove duplicates

- [x] **Step 1: Failing tests** (`tests/scan/dedupe.test.ts`, `tests/scan/pipeline.test.ts`): `sameRise` is true when more than half of the smaller sorted cell list is shared, false at exactly half; `dropDuplicates` keeps the higher score and, on a tie, the larger footprint; two joined domes that both tracers find give one candidate per dome; two domes that touch but share no cells are both listed.
- [x] **Step 2:** `src/scan/dedupe.ts`: footprints compared as sorted copies of `Blob.cells` with a two-pointer walk, after a cheap centre-distance check. No full-size array.
- [x] **Step 3:** In `runPipeline`, keep each scored rise's sorted cells beside it, run `dropDuplicates` over the small and large lists together before either is cut to length, then cut each as before.

### Task 3: Scale-fair "seen at scales"

- [x] **Step 1: Failing tests** (`tests/scan/scales.test.ts`): cosine domes 1 m high, 6, 10, 20, 30, 45 and 60 m across read 3 of 3; a plane and gently rolling ground (a core placed on them) read 0 of 3; `boxMean` matches `meanFilter` at any cell and radius.
- [x] **Step 2:** `src/scan/scales.ts`: one integral image of the smoothed grid; radii R, 2R and 4R (R half the rise's width, never under 5 m); a scale is seen when the mean over the core (cells at 50% of the rise's own height or more) of ground height minus the box mean is over `PERSIST_M` (0.25 m).
- [x] **Step 3:** `runPipeline` builds the integral image for the rank pass only, and drops the 5 m relief array that only the old count read. The 15 m and 36 m arrays stay for the penalties.

### Task 4: Slope-proof height (built, then dropped on 2026-12-16)

Built and benchmarked, then reverted: the second trace found hundreds of natural knolls (background at 70+ from 2.6 to 9.4 per km2) for 3 more labelled mounds at 70+, and dropped one tall mound from 96 to 51. Colin chose to ship the other three fixes and leave slopes for later.


- [ ] **Step 1: Failing tests** (`tests/scan/pipeline.test.ts`, `tests/scan/scales.test.ts`): a 1 m dome 30 m across on an 8% slope is listed with a height of 0.8 m or more; the same dome on level ground keeps its `0.10.1` height and its score within 2 points; a bare 8% slope lists nothing; a convex shoulder (level ground breaking into an 8% fall) lists nothing at 70+; `planeHeight` of a dome on a tilted plane equals its height on level ground within 0.05 m.
- [ ] **Step 2:** Second trace on the smoothed grid minus its 50 m box mean (`riseHeight`, `findBlobs` with the core, `splitBlobs`, the same size and edge checks). A rise it finds is kept only when it is not the same rise as one the first trace found (`sameRise`), and then goes through the same checks and penalties.
- [ ] **Step 3:** Every small-pass rise's height becomes the 95th percentile of its core above a least-squares plane fitted to the ground R to 1.5R from its centre (`planeHeight`), before the penalties and the score read it.

### Task 5: Height marks to 8 m

- [x] **Step 1: Failing tests** (`tests/scan/score.test.ts`): `heightFit` is 1 from 1 to 8 m, 0.5 at 10 m and 0 at 12 m and above; below 1 m unchanged.
- [x] **Step 2:** Change `heightFit` in `src/scan/score.ts`. `scoreLarge` is not touched.

### Task 6: Version, notes, measure, PR

- [x] **Step 1:** `ENGINE_VERSION = '0.11.0'`; a "Since engine 0.11.0" note in `docs/mcp.md`; a ROADMAP entry in the house form (what changed, on the benchmark: still to run, the cost, not done); D1 in the handoff list marked built with the benchmark pending.
- [x] **Step 2:** `measure` three times again: within 1.25 times the baseline (4273 ms, 378 MB peak; 0.10.1 read 4259 ms alternately).
- [ ] **Step 3:** `npm run lint`, `npx tsc --noEmit -p .`, `npm test`, `npm run build`, `npm run mcp:build`. Push and open a draft PR with both measure results and "benchmark still to run". Do not merge.
