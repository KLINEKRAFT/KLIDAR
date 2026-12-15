# KLIDAR Scan Engine and Known Sites: Design

Date: 2026-12-11. Builds on `2026-12-11-klidar-design.md` (phase 2 of that doc).

## Intent

Make the Scan view button do real work. Tap Scan, and KLIDAR reads the 1 m bare-earth elevation for what is on screen, finds mound-shaped rises, and drops ranked candidates, each with a score, an outline, the evidence, and the likely non-archaeological explanation.

Alongside it, Colin keeps a private list of known mounds and sites he researches himself. That list does three jobs:

1. **Test set.** Scan over known sites and report how many were caught and how many false hits came with them. This is how the scan gets tuned and how we know it works.
2. **Map layer.** Known sites show as their own marker, separate from candidates.
3. **Filter.** A candidate on a known site is labeled "Already recorded" and is not counted as a new find.

First test target: Spiro Mounds (34LF40, Le Flore County), a public state park with twelve recorded mounds: one burial mound, two temple mounds and nine house mounds. The house mounds sit inside the scan's size target; the big mounds check that the relief step sees anything at all.

## Goals

- A scan of the visible area (up to about 2 km across) finishes on an iPhone in seconds, off the main thread, with progress and cancel.
- Every candidate carries its score and the reasons behind it.
- Accuracy is measured against known sites, not eyeballed.
- Known sites are private to Colin.

## Non-goals (this phase)

- Machine learning. Revisit once the notebook holds enough labeled finds.
- Hunt mode (county-wide), point clouds, Canada (NRCan HRDEM), the sun-angle slider.
- The notebook itself (saving candidates, notes, exports) is the next phase; this phase only adds the Supabase pieces known sites need.

## Anti-goals

- Never publish or share site or candidate locations. No public URLs, no share links, nothing sent anywhere automatically.
- Never commit Colin's known sites to the repo. The only coordinates in the repo are a published public site used as a test fixture (Spiro).
- Never present a candidate as a confirmed site.

## Constraints

- Phone does the work (approach A from the main design). Runs in a Web Worker.
- Elevation is read in its native projected coordinates (UTM), never Web Mercator pixels.
- Memory: scan grids stay at or under 2048 x 2048 cells.
- Data source: USGS 1 m project DEMs on the public prd-tnm bucket (`StagedProducts/Elevation/1m/Projects/...`), read with range requests. Verified CORS and Range for Tulsa, Osage and Le Flore counties. S1M has gaps there.
- Storage: Supabase (decided 2026-12-11), with row-level security so only Colin's login reads or writes his data.
- Only add known sites from published sources. Oklahoma Archeological Survey site records are confidential.

## Approaches considered

**A. Classic terrain analysis, on the phone (chosen).** Relief math from the Relief Visualization Toolbox (RVT), the flipped-terrain mound finder from Iowa's LiDAR Surveyor, shape scoring, and a template check after Davis, Sanger and Lipo (South Carolina), whose comparison found a combination of methods beats any single one. No training data needed, explainable scores, runs in a worker.

**B. Deep learning (YOLO-style detector).** Strong in Maya and European work, but needs hundreds of labeled North American mounds and no trained model exists to borrow. Deferred until the notebook has labeled finds.

**C. Server-side scan with Python tools (RVT, WhiteboxTools).** Mature libraries, but needs an always-on server and slows browsing. Ruled out by approach A of the main design.

## Design

### Pipeline (one shared module, runs in a worker)

1. **Find tiles.** Work out which 1 m project tiles cover the view (UTM zone and tile index from the view bounds), fetch only the needed window plus a 60 m margin, with geotiff.js.
2. **Clean.** Fill no-data holes from neighbours; light 3 x 3 smoothing.
3. **Relief at three scales.** Simple local relief model (elevation minus a mean-filtered surface) at radii matching the app's existing 5, 15 and 36 m relief settings.
4. **Flipped terrain.** Invert the surface and fill pits (priority-flood). Fill depth on the inverted surface is each rise's height above its spill level, which gives clean mound footprints and heights.
5. **Blobs.** Connected regions from steps 3 and 4; measure size, height, circularity, rectangularity, elongation, flat summit, surrounding ditch.
6. **Persistence.** Keep blobs that show up at more than one scale.
7. **Template check.** Correlate each blob with an ideal dome of the same size; low correlation lowers the score.
8. **Context penalties.** On or beside NHD drainage (pond dams), regular fields of small mounds (natural mima mounds), rectangular flat tops (house and well pads), long linear ridges (terraces), pit-and-mound pairs (tree throws).
9. **Known-site check.** Candidates overlapping a known site are tagged "Already recorded".
10. **Rank.** Score 0 to 100; keep the top 20 in view.

Target size: 0.5 to 4 m tall, 8 to 60 m across. Expect three or more false hits per real feature.

### Candidate output

Extends the existing `Candidate` type: id, score, centre (lat/lng), outline, height, diameter, the evidence list (which steps fired and how strongly), the likely alternative explanation, and `recorded` (true when on a known site). The `sample` flag goes away once real scans exist.

### App changes

- Scan view runs the real pipeline. The existing scanning panel shows the real steps and adds Cancel.
- Candidates draw as corner-bracket reticles with tags such as `C-01 · 82`; recorded ones get a muted "Already recorded" tag.
- Known sites: their own marker (distinct from candidate reticles), toggled in the Layers sheet.
- Settings gets a Scan accuracy screen: run the test set, see caught / missed / false hits per site and overall.
- No-coverage and no-tile cases say so plainly.

### Known sites and Supabase

- Table `known_sites`: id, owner, name, kind (burial, platform, house, effigy, earthwork, other), centre, optional outline, approximate size, source and source link, `is_test` (used in the test set), notes, created and updated times.
- Row-level security: owner only. Sign-up disabled; Colin signs in with an email link.
- Adding sites: long-press on the map, or import a CSV or GeoJSON file. Editing and deleting from the site's card.
- The Supabase URL and public key live in Vercel environment variables, not the repo.

### Testing

- A small Spiro elevation clip (public USGS data, public site) is committed as a test fixture so the pipeline is tested offline, test-first.
- Unit tests per pipeline step with synthetic terrain (a dome, a pond dam, a ridge, a flat pad, a field of small bumps) so each penalty is proven on its own.
- The in-app test set measures real accuracy on Colin's known sites.

## Calls I made (check these)

- Dropped the main design's "persistence across 8 sun directions". Sun angle only changes the picture, not the relief math, so persistence across scales does that job.
- Relief radii reuse the app's 5, 15 and 36 m settings so what you see in Relief view matches what the scan used.
- Top 20 candidates per scan, to keep the card carousel usable.
- Accuracy goal for now: catch the Spiro mounds that still show in the 1 m data, at three or fewer false hits per real mound in the Spiro window. Revisit once Colin's list grows.
- Spiro's big mounds are larger than the 60 m target; the test treats them as "relief sanity" checks, not misses.

## Left to the builder

- Exact thresholds, weights and kernel details, tuned against the Spiro fixture.
- How tile lookup is done (path pattern vs. TNM Access API), as long as it works offline in tests.
- Fill and smoothing method details.
- Port RVT formulas with attribution after checking its licence.

## Ridge pass (engine 0.10.0, bank check 0.10.1)

The dome scorer cannot see effigy mounds: a joined-up serpent is wider than the 60 m footprint cap and is dropped, and the curve fragments left over are penalised as terraces, tree throws and pits. A second pass, `src/scan/ridges.ts`, runs beside it.

- **Find:** a crest is a cell where the surface (Gaussian blur, sigma 1.5 m) curves down across it at 0.06 per metre or more and much less along it. Cells are joined into ribbons, and each ribbon's centreline is its longest shortest path.
- **Keep:** at least 100 m long, no wider than 6 m, bending at least 540 degrees in total and 2.5 degrees per metre, and not following a mapped road. A straight berm or a gentle arc never qualifies.
- **Score:** length, bends, narrowness and crest height, held at 75. Label "Possible effigy or linear earthwork". Evidence says it is not a confirmed site.
- **Fragments:** a small rise within 10 m plus half its width of a kept ridge is part of that ridge and is not scored on its own.
- **Tests:** `tests/scan/ridges.test.ts` and `tests/scan/effigy.test.ts`, with the public Serpent Mound window in `tests/fixtures/serpent.*` (built by `scripts/make-serpent-fixture.mjs`).
- **Bank check (0.10.1):** a ridge is dropped when half or more of its centreline lies within 20 m of open water of any size. The bench check on 13.6 km2 of public background ground (13 areas) gave 3 false effigies at 0.10.0, all river or creek banks or levees, 0.2 per km2; they sat 4 to 14 m from water, and Serpent Mound is never nearer than 49 m. At 0.10.1 there are none, and the Serpent is still found (score 75). The unbounded water mask is built only when a ridge has already passed the other checks, so ordinary scans pay nothing.
- **Not yet known:** the thresholds were set on one real effigy (Serpent Mound) and checked on the Spiro window. The background sample is small and hand-picked, and background is assumed to hold no effigies, so zero false effigies here is not a guarantee. Short, low, branched figures such as Man Mound are a different class and are still missed (known-miss test).

## Supabase project

- Project ref `tbmanlryzjvxzybzzhxr`, API URL `https://tbmanlryzjvxzybzzhxr.supabase.co`.
- The Supabase connector in Claude cannot reach it (different organisation). Until it can, schema changes ship as SQL migration files in `supabase/migrations/` for Colin to run in the SQL editor; if the connector is reconnected with that organisation, Claude applies them directly.

## Sources

- Relief Visualization Toolbox: https://github.com/EarthObservation/rvt_py
- Riley and Artz, LiDAR Surveyor (2012), National Park Service NCPTT: https://www.nps.gov/subjects/ncptt/upload/2012-07.pdf
- Davis, Sanger and Lipo (2018) and (2019), Zenodo records 4779579 and 4779591
- iSEGMound (Schneider 2021): https://rdrr.io/github/keltoskytoi/iSEGMound/
- geotiff.js: https://github.com/geotiffjs/geotiff.js
- Spiro Mounds, Encyclopedia of Oklahoma History and Culture: https://www.okhistory.org/publications/enc/entry?entry=SP012
