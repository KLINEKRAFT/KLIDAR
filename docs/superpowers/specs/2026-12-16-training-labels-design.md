# Training labels and the well-pad check: design

2026-12-16. Approved by Colin in chat the same day ("Ok proceed"). Background: `docs/ROADMAP.md`, the engine review of 2026-12-15 (project doc `engine-review-and-research-2026-12-15.md`) and the look-alike sweep of 2026-12-16 (project doc `engine-training-searches-2026-12-16.md`).

## Why

The 2026-12-16 sweep scanned ground full of look-alikes on engine 0.12.1 and 0.12.3:

- Glenn Pool and Drumright (old oil fields): the top 10 in each were 8 to 22 m bumps scoring 81 to 93 with no flag. Their nearest state well records were 44 to 400 m away, past the 30 m well reach. Spiro Mounds' centre is 68 m from a well record, so widening the reach blindly could mark real mounds.
- Picher (Tar Creek): the mine waste check (0.12.3) took picks at 60+ from 282 to 97, but smaller piles off the 1961 map outlines still score 88 to 96.

The engine review's main point holds: shape alone cannot sort these out. Every project that got usable lists added where the rise sits, a look at aerial photos, and a small model trained on kept and rejected picks. KLIDAR has the review tools (report Keep / Not sure / Reject with reasons, `review_export`); what it lacks is labels that separate the look-alikes the engine needs to learn, and the facts about each pick's setting saved beside them.

## Part 1: labels and setting facts (this PR)

1. **Two new reject reasons**, between "Pad or building" and "Road cut or fill":
   - `well`: "Well pad or tank site" (oil and gas pads, tank batteries, pits beside a well).
   - `mine`: "Mine waste" (chat piles, tailings, strip-mine spoil, dumps).
   "Pad or building" stays for house and barn pads. One list now lives in `mcp/decisions.ts`; `REJECT_REASONS` in `mcp/report/data.ts` is the same list.
2. **Setting facts on every pick** (`src/scan/setting.ts`), saved with the candidate and carried into `review.json`. They change no score:
   - `wells_300m`: state well records within 300 m of the rise's centre.
   - `well_m`: gap from the rise's edge to the nearest well record, metres, or null.
   - `mine_m`: gap from the rise's edge to the nearest mapped mine ground, metres (0 on it), or null.
   Only counts and gaps go into the review file, never a position or a well name.

## Part 2: Colin's review session

About 150 picks, with the report buttons:

- Top 25 in each look-alike box: Picher, Glenn Pool, Drumright, Custer (re-scan them on the build with this PR so the picks carry setting facts).
- Top 50 of the Osage Hills rerun, with the ten kept picks from the 0.8.1 review as a check.
- Reject reason on every reject; "Not sure" is fine.

Then `review_export` for each scan.

## Part 3: the well-pad check (next PR, from the labels)

Candidate signals, each kept only if Colin's `well` rejects drop and the benchmark mounds do not move:

- **Oil-field setting:** `wells_300m` as a soft setting signal, not a hard penalty. A count is safer than nearest distance.
- **Record precision:** OCC records located by footage from the section lines are surveyed; records with only quarter calls sit at a quarter-section centroid and can be 100 m or more off. A reach that grows for imprecise records may catch pads without widening it everywhere.
- **Old aerial photos:** bare ovals on 1930s to 1980s photos, as the Osage review found for #695. Later; needs an imagery source.

## Part 4: other training (roadmap engine-review items 13 to 15)

- Each reject reason becomes a benchmark class with its own count, so "well pads" or "pond spoil" can be watched going down release by release.
- With a few hundred labelled picks, a small model trained on the Mac re-ranks picks beside the hand score. Tested by holding out whole parks or whole boxes, never by random split.

## Not in scope

- Ring finder for large circles (Newark): roadmap milestone 3.
- Natural bluff knolls outranking low mounds (Effigy Mounds): needs `natural` rejects first.
