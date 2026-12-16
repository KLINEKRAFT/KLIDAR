# Score fixes (D1): plan

Date: 2026-12-16. Design: `docs/superpowers/specs/2026-12-15-score-fixes-design.md` (approved by Colin 2026-12-15). Engine `0.10.3` to `0.11.0`. One PR, opened as a draft, merged only when Colin says so and after the benchmark has run on the Mac.

No coordinates or place names here. Every new test uses made-up ground.

## Starting point (engine 0.10.3, measured 2026-12-16)

Cosine domes on a 400 m grid with 3 cm noise, through `runPipeline`:

| Test | 0.10.3 |
| --- | --- |
| 20 m dome, 1 m, level | 96, reads 0.96 m |
| same, 2% slope | 88, reads 0.76 m |
| same, 5% slope | 78, reads 0.50 m |
| same, 8% and 12% slope | not listed |
| 30 m dome, 1 m, 8% slope | not listed |
| 1 m domes 30 to 60 m across | 86 to 88, 2 of 3 scales |
| 40 m dome, 6 m / 8 m | 89 / 79 |
| bare plane, level or 8%, with noise | nothing listed |

Already done before this plan: `dropRepeats` (0.10.3) drops a rise whose centre is inside a better one's radius, within one pass.

## Order

Four commits, each test first, suite and `tsc` green before each.

### 1. Height marks to 8 m (`score.ts`)

- Test: `heightFit` parts for 1, 4, 6, 8, 10, 12 and 13 m read 1, 1, 1, 1, 0.5, 0, 0. The 0 to 1 m ramp is unchanged.
- Change: full marks 1 to 8 m, falling to 0 at 12 m. The large pass is not touched.

### 2. Scale-fair "seen at scales" (`scales.ts`, new)

- `boxSums(g)`: one integral image of the smoothed grid.
- `scalesSeen(sat, g, cells, rise, baseM, heightM, diameterM)`: R is half the width; radii R, 2R and 4R, each at least 5 m. Over the core (cells at 50% of the peak or higher on the rise's own raster), the mean of ground minus box mean at each radius. A scale counts when that mean is over 0.25 m (`PERSIST_M`, unchanged).
- Tests: cosine domes 1 m high, 6 to 60 m across, read 3 of 3. A plane and a plane with gentle rolling ground read 0 of 3 at every size.
- `pipeline.ts` uses it in place of the centre-cell reading. The three fixed relief arrays stay for the penalties.

### 3. Slope-proof height (`slope.ts`, new; `pipeline.ts`)

- Second trace: detrended ground is the smoothed grid minus its 50 m box mean. Its positive part is the rise raster, so no second priority flood is needed (cheaper, and it avoids the false plateau a flood finds where the 50 m box is cut by the tile edge). Rises come from `findBlobs(..., core=true)` on it, with the same size limits and edge and no-data checks.
- Height above a plane for every small rise: least-squares plane through the ring R to 1.5R from the centre, refitted once without ring cells more than 0.15 m above the first fit (a neighbouring mound in the ring). Height is the 95th percentile of the core above the plane.
- Rises from the detrended trace must still stand `MIN_RISE_M` (0.4 m) above the plane. Rises from the normal trace keep their place whatever the plane says, so nothing listed today drops out on height alone.
- Neighbour checks (pimple field, pad beside) still read the normal trace only, so a rise found twice does not count as its own neighbour.
- Tests: a 1 m dome 30 m across on an 8% slope is listed at 0.8 m or more. The same dome on level ground keeps its height and score within 2 points. A bare 8% slope lists nothing. A convex shoulder over level ground gives nothing at 70 or more.

### 4. Remove duplicates (`pipeline.ts`)

- `dropOverlaps`: two rises are the same rise when their footprints share more than half of the smaller one's cells. The higher score is kept; on a tie the larger footprint. Cells are compared sorted, by walking both lists.
- Within a pass, after `dropRepeats` and before the cut to length. This is what removes a rise found by both traces.
- Across the small and large lists only when the two footprints are also within a factor of 2 in area. A small mound standing on a large platform shares all its cells with the platform but is a fraction of its size, so it stays listed (the 0.10.3 rule that a mound on a platform is a mound of its own).
- Tests: a joined pair found by both tracers is listed once; two touching domes that share no more than half are both listed; a 20 m mound on a 120 m platform stays listed beside it.

## Changes made while building (2026-12-16)

- The ring is moved 2 cells out from the traced footprint, which stops a little inside a rise's true foot; otherwise level-ground heights read 5 to 10% low.
- A second-trace rise replaces a first-trace reading of the same rise only when it reads 0.1 m taller. Under the design's "higher score wins" rule, a rise in its own ring ditch was re-measured from the ditch floor by the slope trace and gained points from the ditch, which 0.7.1 ruled out.
- The plane height is used only where the ring fits the plane to 0.1 m root mean square. On the saved tiles, planes through uneven rings read low rises 2 to 4 times too tall (a river-bank rise 0.6 m to 2.9 m), and Man Mound went from 1 to 5 rises at 70 or more. With the check it is 2.
- First-trace rises take the larger of traced and plane height, so none loses height marks.

## Checks before the PR

- The probe table above rerun on the branch, before and after, in the PR.
- `npm test` and `npm run build`.
- Spiro test: same mounds found, near the top, under the time limit.
- Scan time on the Spiro tile within 1.25 times 0.10.3.
- `ENGINE_VERSION` to `0.11.0`, ROADMAP entry.

## On the Mac (Colin, before merging)

- `npm run bench` on this branch against 0.10.3, with `KLIDAR_BENCH_DIR` on the existing bench data.
- Gate: no labelled mound loses its 50+ or 70+ standing; background at 70+ rises by no more than 0.2 per km2; no duplicate pairs; labelled mounds 45 to 60 m across at 3 of 3 rise from about 1% to at least 50%.
- If background at 70+ breaks the gate, raise the bar for rises found only by the detrended trace (Colin's decision 3), do not drop the trace.
