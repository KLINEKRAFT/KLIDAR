# Score fixes (D1): design

Date: 2026-12-15. Status: approved by Colin on 2026-12-15 as written (see Decisions at the end). This changes scoring, so the PR that builds it waits for him to merge.

These four fixes come from the engine review of 2026-12-15. The Oklahoma shapes design (`2026-12-15-oklahoma-shapes-design.md`) leaves them out on purpose. No coordinates or place names are recorded here. Tests use made-up ground only.

## What happens today (engine 0.10.1)

| Item | Where | What it does |
| --- | --- | --- |
| Rises are traced twice | `pipeline.ts` `runPipeline` | The small pass joins `findBlobs(..., core=true)` with `splitBlobs(...)`, and the large pass does the same. One mound can come out of both and is then scored and listed twice. Nothing removes the copy. |
| "Seen at scales" | `pipeline.ts` `RELIEF_RADII = [5, 15, 36]`, `PERSIST_M = 0.25` | Local relief is read at three fixed box radii, at the one cell at the rise's centre. A rise under 10 m across clears all three almost always (about 95%). The centre of a flat-topped rise 45 to 60 m across sits level with its 5 m and 15 m box means, so it almost never does (about 1%). This is 30% of the score. |
| Height | `relief.ts` `riseHeight` (flipped terrain, priority flood) | Height is the fill depth above the level where the rise would spill. On a slope the uphill ground is higher than the top of a low dome, so the dome never closes and is not traced at all. Where it is traced, its height is too low. |
| Height marks | `score.ts` `heightFit` | Full marks from 1 m to 4 m, falling to zero at 8 m. In the small pass (up to 60 m across) a 6 m mound loses half its height marks. |

## The four fixes

### 1. Remove duplicates

- **Rule.** Two listed rises are the same rise when their footprints share more than half of the smaller one's cells. Only the higher score is kept, and on a tie the larger footprint wins.
- **Where.** After each pass scores its rises and before the lists are cut to length, so a copy never takes a place in the list. The rule is applied across the small and large lists as well, since one mound can come out of both.
- **How.** The footprint cell lists the blobs already carry are compared, sorted, by walking both lists together. No full-size array is needed.
- **Pass mark.** A made-up joined pair of domes that both tracers find is listed once. Two domes that touch but share no more than half are both listed.

### 2. Scale-fair "seen at scales"

- **Rule.** With R as half the rise's width, relief is read at three radii tied to its size: R, 2R and 4R, never less than 5 m.
- **What is measured.** Each reading is taken over the rise's core, the cells at 50% of its peak or higher, not at the centre cell. It is the mean of ground height minus the box mean at that radius. A scale counts as seen when that mean is over 0.25 m, the same mark as today.
- **How.** A single integral image of the smoothed grid answers any box mean in constant time. It is built for the rank pass and dropped after it. The three fixed relief arrays stay, because the penalties read them.
- **Pass mark.** On made-up ground, cosine domes 1 m high from 6 m to 60 m across all read 3 of 3. A plane, and a plane with gentle rolling noise, reads 0 of 3 at every size.

### 3. Slope-proof height

This needs two changes, because a dome on a slope is today neither traced nor measured.

**Tracing.** A second trace is run on detrended ground: the smoothed grid minus its 50 m box mean.
- A steady slope becomes nearly flat, while a 30 m dome keeps almost all its height. The mean of a 101 m box takes off only a few centimetres.
- Rises from this trace go through the same checks and penalties.
- Fix 1 then removes any rise that both traces found.

**Measuring.** Every small-pass rise's height is measured above a plane, wherever it was traced.
- The plane is fitted by least squares to a ring of ground from R to 1.5R outside the rise's centre.
- The height is the 95th percentile of the core above that plane, so one tall cell cannot set it.
- On level ground this gives what flipped terrain gives today, to within a few centimetres.

**Pass marks.**
- A 1 m dome 30 m across on an 8% slope is listed with a height of 0.8 m or more. This is the handoff's mark.
- The same dome on level ground keeps its present height and score, within 2 points.
- A bare 8% slope lists nothing.
- A convex shoulder, where a slope steepens over level ground, gives no rise scoring 70 or more.

**Risk.** The detrended trace will also find natural knolls and spurs on slopes that are not traced today. The benchmark gate below is what holds this in check.

### 4. No height penalty up to 8 m in the small pass

- `heightFit` gives full marks from 1 m to 8 m.
- Above 8 m it falls to zero at 12 m.
- The rise from 0 to 1 m is unchanged.
- The large pass scores height in its own way (`scoreLarge`) and is not touched.

## Version, order and benchmark

- **Version.** All four fixes land together as one engine version, in one PR with four commits, each commit with its own tests first.
- **Order (my suggestion).** D1 comes first as `0.11.0`, as the handoff orders it. The Oklahoma shapes milestones then move to `0.12.0` to `0.14.0`, and their benchmark gate is measured against the D1 run instead of `0.10.1`.
- **Gate.** The same gate as the shapes plan, against `0.10.1`:
  - no labelled mound loses its 50+ or 70+ standing;
  - background at 70+ rises by no more than 0.2 per km2.
- **Gate for D1 alone:**
  - no duplicate pairs remain;
  - labelled mounds 45 to 60 m across seen at 3 of 3 rise from about 1% to at least 50%;
  - the background share at 3 of 3 under 10 m falls.
- **Speed and memory.** `npm run bench -- measure` stays within 1.25 times its `0.10.1` time.
- **Where it runs.** The labels are on Colin's Mac. The benchmark runs from a build of this branch with `KLIDAR_BENCH_DIR` pointed at the existing bench data, which is read and never changed. Until it runs, the PR stays a draft and says that the benchmark is still to run.

## Decisions (Colin, 2026-12-15)

1. Duplicates: more than half of the smaller rise's footprint. Yes.
2. Scales: keep the absolute 0.25 m mark.
3. Slopes: yes, detrend at 50 m. If background at 70+ rises past the gate, raise the bar for rises found only by the detrended trace rather than drop the trace.
4. Height: full marks 1 to 8 m, zero at 12 m.
5. Order: D1 first as engine `0.11.0`; the Oklahoma shapes milestones move to `0.12.0`, `0.13.0` and `0.14.0`, and their gate is measured against the D1 run.

## Outcome (2026-12-16)

The benchmark ran on 96 labelled mounds at 18 public parks and 60.8 km2 of background. Fix 3 failed the gate on its own: its second trace found hundreds of natural knolls (background at 70+ from 2.6 to 9.4 per km2) and it dropped one tall mound from 96 to 51. Colin chose to ship fixes 1, 2 and 4 as 0.11.0 and drop fix 3. Merged onto main's 0.10.3, those three give 69 mounds at 70+ (0.10.3: 58) and 2.6 background per km2 at 70+ (0.10.3: 1.2); Colin accepted that rise past the 0.2 gate. The Oklahoma shapes gate is measured against this 0.11.0 run.
