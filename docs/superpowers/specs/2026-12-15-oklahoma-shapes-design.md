# Oklahoma shapes: platforms, groups and rings: design

2026-12-15. Approved by Colin on 2026-12-15. Plan: `docs/superpowers/plans/2026-12-15-oklahoma-shapes.md`.

No coordinates are recorded here. The background research (the Oklahoma deep dive, the engine review and the lidar archaeology knowledge base, all dated 2026-12-15) is in the KLIDAR project docs in the chat app, not in this repo. The numbers this design rests on are repeated below.

Three small changes since approval, made while writing the plan:

- A platform's size line stays `<d> m across · rise <h> m` and its two side lengths move to an evidence line, so no new field has to travel through the saved rows.
- Rises already flagged as a pimple field are left out of groups, as the pond, well, road and pit ones are.
- If the sameness rule costs a labelled mound on the benchmark, it is left out and recorded as tried (the gate in goal 4 comes first).

## Why

Oklahoma's earthworks are mound centres (several mounds of mixed sizes round a plaza, the big ones flat-topped and often oblong) and ancestral Wichita ring forts (a ditch with a bank inside, 50 to 160 m across). Engine 0.10.1 was run on clean shapes at the published sizes:

| Shape | Today |
| --- | --- |
| Oblong platform, 69 by 27 m, 1.8 m high | 32, labelled "House or well pad" |
| Square platform, 61 m, 5 m high | 63, labelled "House or well pad" |
| U-shaped ring, 76 m | not listed |
| Circular ring, 50 m | not listed |
| Wide hollow ring, 120 m | not listed |
| Natural pimple mounds 1.2 m high, 90 m apart | 97, no flag |

Colin wants KLIDAR to find more than round mounds, starting with what was actually built in Oklahoma.

## What Colin sees

Three new kinds of entry in a scan's list, beside "Possible mound" and the winding ridge. Layout only; values are placeholders.

```
POSSIBLE PLATFORM MOUND                      score <n>
<d> m across · rise <h> m
Footprint <a> by <b> m
Flat top about <a> by <b> m
Sides <n>% slope, clear on <k> of 8 sides
Could also be: House or well pad   (only when there is a reason, and the reason is shown)

POSSIBLE RING OR ENCLOSURE                   score <n>
<d> m across · ditch <h> m
Ditch about <w> m wide, seen round <p>% of the circle
Bank inside the ditch          (when found)
Low rise at the centre         (when found)

GROUP OF RISES                               score <n>
<span> m across · tallest <h> m
<n> rises within <span> m
Different sizes: largest <a> m, smallest <b> m
Open space about <p> m across between them
```

- A rise that belongs to a group gains one evidence line, "Part of a group of <n> rises of different sizes". Its own score does not change.
- A rise among many alike over a wider area gains "<n> similar rises within 300 m" and the pimple-field label.
- Same ranked list as today, with the kind shown and filterable. Rings and groups have their own score ceiling and a per-tile limit, as ridges and large rises do, so they never push a strong mound off the list.

## Goals

1. A textbook platform (flat top, 1 m or more high, square or oblong) scores 70 or more and is not called a pad without a stated reason.
2. A ring 40 to 170 m across with a ditch 0.3 m or more deep is listed as a ring, closed or U-shaped, single or concentric.
3. A mound-centre pattern is listed once as a group. A sparse field of look-alike natural mounds is flagged.
4. The benchmark does not get worse, measured against the score fixes run (engine 0.11.0, which lands first; these milestones are 0.12.0, 0.13.0 and 0.14.0): no labelled mound loses its 50+ or 70+ standing, and background possibilities rise by no more than 0.2 per km2 at 70+. Rings on background ground stay under 0.1 per km2 and groups under 0.05.

## Non-goals

- Rings ploughed flat (no relief left). That needs old aerial photos, a separate piece of work.
- Anything under 8 m across (house mounds, storage pits).
- The engine-review fixes (duplicates, scale-fair "seen at scales", slope-proof height, tall-mound height). They are a separate design and can land before or after this.
- Building footprints, land status, a trained model.
- Groups that straddle two tiles.
- A new phone layout. The new kinds use the existing card and sheet.

## Anti-goals

- Site positions in git, tests or fixtures (`CLAUDE.md` rule 4). Fixtures are synthetic. Real rings and platforms are checked only through the Mac benchmark folder, and only at public parks.
- Labels that claim who built something ("fort", "Wichita", "Caddo", "temple"). The engine says what the shape is.
- A bonus added to a member's score because it is in a group. Engine 0.9.0 tried sparing tall look-alike groups from the pimple penalty and background rose by 1.1 to 9 per km2.
- Raising background to gain a synthetic pass.
- Copy that encourages visiting, digging or sharing a location.

## Constraints

- `src/scan/` is shared by the phone worker, the hunt and the Mac connector. All of it runs off the main thread.
- Phone memory is tight (about 269 MB peak in the worker). The ring pass must reuse what the ridge pass already computes and add no new full-size float array beyond one mask at a time.
- Time: a tile takes about 3.7 s on the Mac. Budget: plus 25% for all three parts together.
- Tests first, suite green, `tsc` clean. Bump `ENGINE_VERSION` in each PR. Run `npm run bench` before and after and put both in the PR. Add a `docs/ROADMAP.md` entry in the house form (change, on the benchmark, the cost, not done).
- Merge only when Colin says so.

## Approaches

Colin handed over how it gets built; the picks are Claude's.

**Platforms**

1. *Narrow the pad rule and add platform evidence inside the existing passes (picked).* Small change, uses measures the footprint already has, keeps catching real pads.
2. A separate detector that slides flat-topped templates at many angles and proportions. Rejected: heavy, and it repeats the rise finder.
3. Lower the pad penalty. Rejected: pads are among the commonest false finds in the Osage and river reviews.

**Rings**

1. *Trace ditch and bank ribbons with the ridge pass's own curvature test, then fit a circle (picked).* Reuses the tracing in `ridges.ts`; handles U shapes and broken ditches; little extra memory.
2. A circle-voting transform over the relief for every radius. Rejected for now: a three-dimensional tally over a 2,000 by 2,000 tile is too heavy for the phone. Could return as a Mac-only pass.
3. Find closed hollows by running the rise finder upside down. Rejected as the main method: a U-shaped ditch drains and is not a closed hollow.

**Groups**

1. *A pass over the rises already found (picked).* No new raster work.
2. A survey-level pass in the Mac connector across tiles. Later; it needs the survey report.
3. A score bonus for members. Rejected (see anti-goals).

## How it works (decided)

Every number below is a starting value for the builder to tune against the benchmark and the tests.

### Part 1: platforms (first PR)

- **New measures on a rise** (`blobs.ts`, `measure`): length and width of the level top (the cells at 80% of peak or more, along the main axis); solidity (area over the area of its convex hull); side slope (`flankSlope` from `large.ts`, for small rises too); and "all round": in eight directions, whether the ground 2 to 10 m outside the foot lies below the top by at least 60% of the rise's height.
- **Platform test:** level top is 30% or more of the footprint, height 1 m or more, side slope 15% or more, stands clear on 7 of 8 sides, solidity 0.85 or more.
- **When it passes:** the dome match is replaced by a match against a flat-topped template built on the rise's own axes (reuse the correlation and plane removal in `template.ts`); roundness is replaced by solidity, so an oblong is not marked down for not being a circle; the title is "Possible platform mound".
- **Pad rule** (`context.ts`, now `rectangularity > 0.85 && flatTop > 0.5`): it also needs a reason, one of: cut into a slope or set against a bank (clear on 6 sides or fewer), under 1 m high, or a mapped road or well record already found beside it. With a reason the penalty stays 0.35 and the reason is in the evidence. Without one there is no penalty, and the evidence says a platform mound and a modern pad look alike and to check the aerial photo.
- The large pass uses the same pad rule. Its score parts are not changed here.
- **Tests** (`tests/scan/synth.ts` has `pad`, `tilted`, `oval`): oblong platform 69 by 27 by 1.8 m scores 70+ as a platform; square platform 61 m by 5 m is listed without a pad label; a pad set against a bank is still a pad; a pad under 1 m on level ground is still a pad; a pad with a road beside it is still a pad.

### Part 2: groups and sameness (second PR)

- **Sameness.** For a rise up to 30 m across, count rises within 300 m whose width and height are both within 35% of its own. Six or more adds the pimple-field penalty (0.25, rising to 0.4 at twelve) with the line "<n> similar rises within 300 m". This sits beside the two existing checks. Built in engine 0.12.5 with other thresholds (rises 150 to 400 m away, up to 50 m across and 1.5 m high, 25 or more alike); see the ROADMAP section "Sameness: wide pimple mound fields".
- **Group finder.** Input: every rise the pipeline traced before the score cut, small and large, less those claimed by a ridge or ring and those with a pond, well, road, pit or pimple-field flag. Link rises within 150 m of each other; keep clusters of 3 to 15 spanning 400 m or less. A cluster is a group when its sizes differ (largest width at least 1.6 times the median, or heights varying by 40% or more), it has an anchor (one member 25 m or more across and 1 m or more high), and its members stand on one level (feet within 3 m of each other).
- **Open space** between members (largest empty circle 40 m or more) adds to the score and the evidence; it is not required.
- **Output.** One entry per group: centre at the centroid, outline round the members, size = span, rise = the tallest member. Score from member count, how different the sizes are, the anchor's own score, and open space. Held at 75; at most 3 per tile.
- **Tests:** seven mixed mounds in a horseshoe 250 m across give one group; a uniform dense field gives none and keeps its flag; 1.2 m mounds 90 m apart are flagged and score under 60; three alike knobs give none; the river-bank fixture gives none.

### Part 3: rings (third PR)

- **Shared ribbon tracer.** Lift the crest tracing out of `findRidges` so it can run for crests (banks) and, with the sign flipped, for troughs (ditches). Ridges keep using crests exactly as now. A ditch 8 to 10 m wide curves too gently for the present 1.5 m scale; whether a second, wider scale is needed is settled by the 120 m test below.
- **Circle fit.** Least-squares circle through each ribbon. Keep it when the radius is 20 to 85 m, the misfit is under 2 m or 5% of the radius, and ditch covers 55% or more of the circle. Ribbons on the same circle are merged and their coverage added, so a broken ditch counts once. Circles sharing a centre are one entry with "<n> rings".
- **Relief.** Ditch depth is the ground either side less the ditch floor; it must be 0.25 m or more.
- **Supporting evidence:** a bank ribbon just inside the ditch; a rise from the small pass near the centre; more than one ring.
- **Dropped as look-alikes:** a mapped road along half or more of it (drive loops, roundabouts); open water within 20 m along half or more, or water inside it (pond and lagoon rims), using the same water mask the ridge pass asks for; a trough that carries a channel in the flow grid (old river bends); an interior more than 0.5 m below the outside (pits). Rings under 40 m across are not looked for (stock tanks, feeders, round pens).
- **Claims.** Small rises lying on the ring's line are part of it and are not listed as mounds. A rise at the centre stays, with "Inside a ring" in its evidence.
- **Output.** Centre of the circle, size = diameter, rise = ditch depth, outline = the circle. Label "Possible ring or enclosure". Score from coverage, relief, fit and supporting evidence. Held at 75; at most 5 per tile.
- **Tests:** U ring 76 m; circle 50 m; four concentric rings 8 m apart; a 9 m wide hollow ring 120 m across; a ring with a 0.8 m centre mound (ring listed, mound listed, not one 52 m rise as today). Negatives: `meander` troughs, a pond rim, a road loop, contour terraces, the river-bank and Spiro fixtures give no ring; the Serpent fixture still gives one ridge and no ring for its coiled tail.

### Shared

- **Kind.** Candidates carry a kind (mound, platform, large, ridge, ring, group) so titles, size lines (`altText.ts`) and filters stop keying on the look-alike text. The review file and `candidates.json` carry it too.
- **Benchmark on the Mac.** Add public ring earthworks and more platform parks to the labels file there, never to git.

## What this does not solve

- A real group of built mounds that are all alike (Mound City) will still read as a pimple field unless a ring or wall encloses it. If the sameness rule costs a labelled mound on the benchmark, it is left out and recorded as tried.
- Duncan and Edwards-type rings in ploughed fields have no relief to find.
- Old river bends on floodplains will be the main false ring; the flow and water checks are untested on real ground.
- The synthetic shapes are cleaner than worn earthworks. Real ground decides the thresholds.

## Left to the builder

- All thresholds and score weights, within the goals.
- Whether the ring pass runs on the phone by default: measure peak memory; if it adds more than about 15 MB, run it in hunts and on the Mac only.
- Which public ring parks to use on the Mac benchmark (candidates are in the knowledge base; each needs its public status confirmed).
- How concentric rings are drawn and counted.

Settled in the plan: the kind is a new field on scan results and in the connector's files, with no database change. A saved find or a phone hunt row has no kind column; a ring, group or ridge is still recognised there by its label, and a saved platform reads as "Possible mound" with its evidence lines intact.

## Open with Colin

None blocking.

- Same list with a kind filter, or separate lists? The same list was chosen.
- Deer Creek is the best real test for rings (public land, never dug, ring known to show). Its location is restricted; asking the state survey or the Corps for it is Colin's call.

## Build order

1. Platforms and the pad rule.
2. Groups and sameness.
3. Rings.
