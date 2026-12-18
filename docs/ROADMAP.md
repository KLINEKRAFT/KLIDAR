# KLIDAR roadmap

Written 2026-12-11 for the handoff to Claude Code. Read `CLAUDE.md` first: its hard rules apply to every milestone.

## Where things stand

**Done and merged** (PRs 1 to 5):

- Map shell, with terrain from the 3DEP ImageServer.
- On-device scan engine (relief, rise height, blob metrics, dome template, drainage penalties, scoring).
- Candidate reticles and the swipe card.
- 19 public earthwork site profiles (`#/sites`).
- Known-sites table, preloaded.
- Email and password sign-in inside the home-screen app.

**Done, in PR 6 (`design/notebook`):**

- Saved finds and comparison against new scans.
- Snapshots.
- Notebook page.
- KMZ and ZIP exports.
- The migration has been run on Supabase and Colin has checked the preview.

**From the original 12-screen design** (`docs/superpowers/specs/2026-12-11-klidar-design.md`), checked 2026-12-15: candidate detail, the no-coverage screen, section-township-range search, sky view and the sun-angle slider, the rest of Settings, context layers, 3D point clouds, Canada, hunt mode and field mode are built (see the milestones below). The first-launch legal screen was built, then removed on 2026-12-15.

**Not built yet:** the Oklahoma Archeological Survey (OAS) report (M10).

## How to work

- One milestone per branch and per PR. Merge only when Colin asks.
- Brainstorm and plan with Colin before any milestone marked **Ask first**. Those milestones have open product questions.
- Run migrations through the Supabase connection with `apply_migration`, and commit the same SQL file to `supabase/migrations/`.
- After pushing, check that the Vercel preview built. Use `get_runtime_errors` on any function change.

---

## M0. Close out the notebook (small)

1. Merge PR 6 once Colin says so.
2. Fix the deferred minors from the notebook review:
   - Find numbers are reused after the highest find is deleted. Add a per-owner counter table and have `next_find_seq` increment it.
   - Add `set search_path = ''` to `next_find_seq` and `finds_touch`, and schema-qualify the names inside them. Then run `get_advisors` and fix what it reports.
   - On Delete, remove the `find_snapshots` rows together with the files, so a partial failure can't leave broken thumbnails.
   - Remove the find sheet's `klidar:snapshot-saved` listener when the sheet closes.
   - Remove the no-op `triggerRepaint` in `captureFind`.
   - CSV export: prefix any cell that starts with `= + - @` with `'`.
   - Make the export sheet read `store.get().finds` when the export is pressed.
   - When the error is `'offline'`, the toast should say "Can't reach the notebook right now".
3. Add the tests the review asked for:
   - the main.ts snapshot path (jump, settle, capture);
   - `afterScan` with a hanging service;
   - delete with an orphaned file present.
4. Add GitHub Actions CI that runs `npm test` and `npm run build` on every PR.

**Done when:** the advisor shows no warnings, CI is green on a PR, and the suite passes.

## M1. Candidate detail (screen 6)

Opening a candidate card, or tapping a reticle, opens a full sheet with:

- Four sun-angle hillshade tiles (NW, NE, SE, SW), rendered on the phone from the scan grid that is already in the worker. Keep the last scan's grid in the worker and ask it for a tile.
- A cross-section line through the long and short axes, drawn as an inline SVG profile with Geist Mono metres.
- Measurements, evidence bars for each score component (from `src/scan/score.ts`), and the "could also be" line.
- Actions: Save, 3D (still the toast until M6), Maps (opens Apple Maps at the coordinates, and only on tap), and Dismiss.
- Dismiss hides the candidate. Keep a small local list of dismissed positions so they stay hidden on rescans. Use localStorage wrapped in try/catch; no server needed.

**Done when:** every part is tested, and the 390 x 844 screenshot passes the look-and-feel rules.

## M2. First launch, Settings and search

- **First-launch screen** (screen 11): what KLIDAR does, the legal ground rules (the laws, and the OAS number), and a one-time "I understand" that is stored locally. It must appear before the map is usable on first run.
- **Settings** (screen 12). Add:
  - Coordinate format: decimal, DMS, UTM.
  - Scan sensitivity, which maps to the score cutoff.
  - Data sources, showing which elevation source the last scan used.
  - Cache: clear the tile cache.
  - Laws and reporting page.
  - About, with the version and `ENGINE_VERSION`.
- **Search** (screen 2):
  - Oklahoma section-township-range input, from the BLM PLSS service. Test CORS first. (The general `api/proxy.ts` was removed in the December 2026 audit; add a narrow function for one service if CORS ever fails.)
  - Recent spots, kept locally.
- **No-coverage screen** (screen 4): when a scan finds no 1 m tiles, show the lidar coverage outline and a "nearest coverage" button.

## M3. Terrain views

- **Sky-view factor** as a terrain view. The Layers option is currently disabled. Compute it in the worker from the DEM over 8 to 16 directions.
- **Sun-angle (azimuth) slider** for hillshade.
- **Height exaggeration slider**, if it isn't already wired to the terrain.
- Cache computed rasters per window so switching views doesn't recompute them.

## M4. Context layers (screen 3)

Endpoint status is in `docs/endpoint-tests.md`.

| Layer | Source | Use |
| --- | --- | --- |
| Water | NHDPlus HR (CORS ok) | Map layer. Also feed NHD flowlines into the scan's drainage penalty, beside the D8 flow already there. |
| Historic topo | USGS topoView (1884 to 2006) | Map layer with a year picker |
| Aerial | NAIP on the new FPAC host | Map layer |
| Soils | SSURGO WMS (CORS ok) | Map layer, plus a soil line on candidate detail |
| Territories | Native Land API through `/api/territories` (free key in `NATIVE_LAND_KEY` on Vercel) | Done: looked up for the map centre only while shown, never cached or stored, with Native Land credit and a not-official-boundaries note |

Each layer shows its source and year in the Layers sheet.

## M5. Scan quality (Ask first)

- Use the notebook's statuses (Promising and Ruled out) and the known sites as a labelled set. Add a "Scan accuracy" report in Settings that compares engine scores against those labels. Done: Settings, Scan accuracy shows how often a Promising find outscores a Ruled-out one, what each score cut-off keeps, and (after "Rescan labelled finds") the current engine's scores and which score parts and look-alike flags differ between the two.
- Tune the kernel sizes and penalty weights against that report, and bump `ENGINE_VERSION`. Waiting on labels: needs about 10 Promising and 10 Ruled out finds before tuning means much.
- Machine learning stays out until there are enough labelled finds. Revisit then.

## M6. 3D point clouds (screens 7 and 3D buttons). Ask first

- Source: 3DEP Entwine Point Tiles in `usgs-lidar-public`. GET has CORS but the preflight is refused. Test a real `ept.json` and a data file first; if needed, add the bucket host to the proxy. Done: plain GETs work from the browser, so no proxy is needed. `/api/pointclouds` picks the datasets covering a spot from the public index; the worker reads and decodes the LAZ tiles with laz-perf.
- Show the points around a candidate (about 150 m box) with three.js or a lightweight EPT/COPC reader in a worker.
- Controls Colin asked for:
  - colour by height, class or intensity, with user-adjustable colours;
  - exaggeration;
  - slice;
  - an exploded layer view modelled on his wireframe analysis-poster reference.
- Wire up the 3D buttons on the card, the detail sheet and the rail. Done (the rail opens the map centre).
- Open: match the exploded view to Colin's wireframe poster reference once he shares it; the first version stacks the classes with a wireframe frame under each layer.

## M7. Canada

- NRCan HRDEM 1 m mosaic COGs, found through the STAC API (CORS and range requests both pass).
- Route elevation by country in `src/elevation/tiles.ts`.
- Point clouds (NRCan COPC) come after M6.

## M8. Hunt mode (Ask first)

- Colin draws an area, such as a county.
- A server job runs the same scan module, tile by tile, and writes a ranked review queue.
- Options to raise with Colin:
  - a Vercel Cron plus queue function;
  - a Supabase Edge Function with `pg_cron`;
  - a Vercel Sandbox.
- New tables: `hunts` and `hunt_candidates`, both owner-only RLS. The results feed the same card and notebook flow.
- The scan module must stay shared (no forked copy) so the phone and the job score identically.
- Built (PR for M8):
  - Vercel function `/api/hunt-work` plus a queue in Supabase (`hunts`, `hunt_tiles`, `hunt_candidates`). It runs `src/scan/pipeline.ts` unchanged, through `src/hunt/scanTile.ts`.
  - Tiles have a 1.8 km core and a 100 m overlap. A candidate is kept only by the tile whose core holds its centre.
  - Two ways to run:
    - Scan now on the Hunts page: the phone's own token, its own tiles, about 30 s per call.
    - A daily Vercel Cron, authenticated by `CRON_SECRET`. On Hobby, cron runs once a day and a function runs at most 300 s, so the cron alone covers about 30 tiles a day.
  - The cron path uses a worker secret checked by SECURITY DEFINER functions (`hunt_claim`, `hunt_submit`). It needs no Supabase secret or service-role key.
  - Setup by Colin:
    - Run `supabase/migrations/20261213_hunts.sql`.
    - Run `select public.hunt_worker_rotate();` once and put the value in Vercel as `HUNT_WORKER_SECRET`.
    - Add `CRON_SECRET` (any long random string) in Vercel.
  - Not confirmed: whether Vercel Cron reaches a deployment behind Vercel Authentication. Scan now works either way.
  - Later: county lookup instead of drawing, and a retry button for failed tiles.

## M9. Field mode (Ask first; approved)

- Offline areas: cache tiles and the notebook for an area.
- GPS position, and a direction and distance to a find.
- Phone photos attached to a find.
- No public sharing.

Built (v0.7.0):

- **Offline areas** (Settings, Offline areas). Saves the base Hillshade tiles for the map view, up to 2,000 per layer, to a Cache Storage cache per area (`klidar-area-<id>`). The same base sits under Relief and Sky view; Slope, the computed relief and sky overlays, scans and 3D still need a connection. A service worker (`public/sw.js`) answers tile requests from saved areas, keeps the app shell and fonts (precached on install, old builds pruned) so the app opens without signal, and never touches `/api/` or Supabase. Clear cache leaves saved areas alone.
- **Notebook copy.** The last loaded list of finds is kept in localStorage on the phone and shown when Supabase can't be reached. It is removed on sign-out.
- **My location** (rail). The first tap used to show a field notice (removed 2026-12-15; it now turns on at once). The notice covered: landowner permission, look don't dig or collect, the Oklahoma laws and OAS, and that the position stays on the phone. The position and compass live in memory only; they are never saved or sent. The watch pauses while the app is in the background.
- **Direction to a find.** The find sheet shows the straight-line distance, compass point and bearing, with an arrow that turns with the phone's compass. It says plainly that it is not a route.
- **Phone photos.** Add photo on the find sheet opens the camera or library. The photo is scaled to 2,048 px and re-encoded as JPEG, which drops EXIF (including the camera's GPS tag), then stored in the private `find-snapshots` bucket like a snapshot, with view `photo`. No migration was needed.

## Place search (added after M9)

- The search bar also takes towns, cities, counties and ZIP codes ("Spiro, OK", "Le Flore County", "74953").
- Counties, incorporated places, Census-designated places and ZIP areas come from the Census Bureau's TIGERweb, so a county or ZIP fits its whole outline. OpenStreetMap's Nominatim fills in Canada, small communities and landmarks. Neither needs a key.
- Only the typed place name is sent, and only when Enter is pressed. Coordinates and sections are still handled on the phone.

## Profile tool and well records (added after place search)

- **Profile:** the rail's Profile button (or Profile on a find) draws a line of up to 500 m. The scan worker reads the ground every metre along it from 1 m lidar, reusing the last scan's grid when it covers the line. The sheet shows the profile and a plain reading of its shape (rounded rise, flat-topped rise, dip, slope or flat), always worded as a possibility.
- **Well records:** in Oklahoma, scans and the server hunt check the Oklahoma Corporation Commission's public well records (RBDMS). A rise within 30 m of its edge to a mapped well is penalised as a likely well pad, and the evidence names the record. Only the scanned box is sent; a slow or failed lookup (8 s limit) gives no wells and the scan goes on. Engine 0.4.0.
- **Wells layer:** Layers, Oil and gas wells, draws the records for the view at zoom 12 and closer. A tap names the well.

## Openness and micro-contours (added after the profile tool)

- **Views:** two more computed views in Layers, worked out in the scan worker from the 1 m window already read: **Openness** (half the difference of positive and negative openness, 15 m radius, 8 directions) lights rounded rises and darkens ditches whatever the sun direction; **Contours** draws a line every 0.25 m over a dimmed hillshade, brighter on whole metres, from a lightly smoothed surface so lidar speckle does not draw lines.
- **Wording:** the Layers copy says a ring or bright dome can also be a natural knoll, spoil or a modern pad. Nothing new is fetched or sent.

## Ponds and dams as look-alikes (added after openness)

- **Lidar ponds:** the scan finds pond water in the 1 m lidar itself: a very smooth patch (under 4 mm of roughness against 6 to 10 mm on a ploughed field), lying level (tilt under 0.35 %), 100 m2 to 5 ha, with the ground around it standing higher. A rise with at least 20 m2 of that water within 8 m of its foot, and standing above it, is penalised as a likely pond dam or spoil, and the evidence says so. Checked on 1 m 3DEP near Spiro (five farm ponds found, no field patches) and in Payne County (four lakes and ponds outlined exactly).
- **Mapped ponds:** USGS NHD lake, pond and reservoir outlines for the scanned box back the lidar check up, within 15 m of a rise's foot since the outlines are often 5 to 15 m off. The lookup has the same 12 s limit as the streams; a slow or failed one gives none and the scan goes on. Engine 0.5.0.

## Claude Desktop connector (added after ponds)

- **What:** a local MCP server (`mcp/`) that Claude Desktop on Colin's Mac starts by itself. Claude can start a long area scan (up to 3000 km2, the same tiles and engine as hunt mode), check progress, list possibilities, look at any of them as hillshade, openness and 0.25 m contour images, and write a report with an overview map and candidate sheets. Setup is in `docs/mcp.md`.
- **Read-only and private:** it never touches the Supabase project and has no public endpoint. It reads public USGS lidar, NHD water and state well records, and writes only to `~/Documents/KLIDAR Reports`. Jobs keep going in background threads while Claude Desktop is open and pick up where they left off if it is reopened.
- **Wording and law:** every result is called a possibility. Each report carries the laws and the reporting contact for the state (Oklahoma, Florida, or the SHPO elsewhere) and a privacy note.

## Pinned detail area (added after the Desktop connector)

- **What:** in Layers, pick a radius (250 m, 500 m or 1 km) and pin it at the map centre. The phone reads that box once at 1 m and draws the current view over it, kept in place while the map pans and reused when the view, sun or exaggeration change. A dashed box shows it on the map. Every view but slope is drawn from it, plain hillshade included.
- **Sharper up close:** a box up to about 1.1 km a side is drawn at half-metre pixels, by bilinear interpolation of the 1 m grid before shading, so it stays smooth past the service's zoom 18. The copy says the lidar is still 1 m and the finer pixels add no new detail. Contour smoothing now scales with the cell size.
- Nothing new is fetched or sent: it reads the same USGS 1 m tiles the views already use.

## Long-press menu and view status (added after the pinned detail area)

- **Long-press menu:** a long-press on the map (or a right-click on a computer) opens a short menu for that spot: pick 250 m, 500 m or 1 km and pin the detail area there, or add a known site, which is what a long-press used to do on its own. While the menu is open the map zooms out to show the dashed box the radius would pin, and pinning zooms in to fill the screen with it.
- **"The layers do nothing" fix:** every pan asked the worker for a new view, and each one downloaded and computed in turn, so the view on screen could be several pans behind. Now a render that a newer one has replaced stops before it computes, and a slow download for an old view no longer replaces the newer window.
- **Status on the map:** the map now says when a view is computing, when it failed (with Retry), when there is no 1 m lidar, and when it is zoomed out past the centre 2 km a view is computed for. Before, all of this showed only inside the Layers drawer, and the base hillshade looked the same as every view. A failed render also takes the old computed view off the map, so it is not mistaken for the new setting.
- Nothing new is fetched or sent.

## M10. OAS report (later; Ask first)

- A PDF report for one find, laid out the way the Oklahoma Archeological Survey wants (confirm the format with OAS first).
- Add a "Sent" status and a sent date.
- The report is only ever saved or shared by Colin by hand.

## Ops, ongoing

- Keep `get_advisors` (security and performance) clean after each migration.
- Confirm Vercel deployment protection (Standard Protection) is still on. It covers preview and per-deployment addresses; the production address is open and relies on the Supabase sign-in.
- Supabase storage cleanup: deleting an auth user doesn't remove their snapshot files. Add a cleanup step if accounts are ever removed.
- Watch storage size; snapshots are about 200 to 400 KB each.

## Pimple mound fields, large rises and the interactive report (after the Spiro check, 2026-12-14)

A connector scan over Spiro Mounds put natural pimple mounds at the top and left out Craig and Brown Mounds. Engine 0.6.0.

- **Pimple mound fields:** the cluster check only counted other candidates within 80 m, and most pimple mounds are under the 0.4 m candidate height. A rise up to 30 m across with eight or more small rises (0.25 m and up, up to 30 m across) within 150 m is now marked "Pimple mound field" and loses 25 to 40 points. On the saved Spiro tiles the field domes fell from 77 to 86 down to 30 to 54, and the two labelled small mounds kept 82 and 71.
- **Large rises:** a second pass keeps rises 60 to 200 m across that are at least 1.5 m high with sides averaging 8% slope or more, scored on steepness, height, compactness and dome match. At most five per scan, added without taking a small rise's place. Their evidence says they are larger than the usual target, and they carry no score-part bars. Brown Mound scores 90 and Craig Mound 67; the natural swells around them score 35 or are dropped.
- **Tile cap:** whole-tile scans (hunts and the connector) keep up to 50 per tile instead of the phone list of 20.
- **Report:** the connector's `write_report` shows the report, a reduced overview and the top sheets in the chat, and saves `report.html`, a self-contained page with a ranked, filterable list, score bars in percent, a clickable overview and a 3D view per top possibility (since 2026-12-15 the lit 1 m surface and the lidar points). `open_report` opens it. The page loads nothing from the network.
- **Not done:** rises in a line along a road (three of the Spiro top scores) are not screened. The thresholds come from one area and need checking elsewhere.

## Roads, ring ditches, mound groups and a faster report (2026-12-14)

Follow-up to the Spiro check. Engine 0.7.0.

- **Report speed:** the connector draws sheets three at a time, gives each 25 seconds, shares one lidar index lookup between nearby candidates and stops asking once the service keeps stalling. The answer says how many sheets were left out. A real 41-candidate report went from 281 s (one stalled lookup) to 20 to 25 s.
- **Large rises:** the label is now "Large rise, natural or built" instead of "Natural hill or knoll". Shape alone cannot tell them apart at that size.
- **Roadside:** a rise under 15 m across within 40 m of a road mapped by the US Census (TIGERweb primary, secondary and local roads) is marked "Roadside fill or spoil" and loses 25 points. The phone scan, hunts and the connector all ask for roads in the scanned box only; a failed lookup changes nothing. A straight-line detector on the relief itself was tried and dropped: it missed the Spiro road and fired on a known enclosure wall.
- **Ring ditch:** the ditch is measured from inside the footprint outward in eight sectors. A ditch of 0.15 m or more on at least six of eight sides of a round rise, no deeper than the rise is high, adds up to 12 points and shows as its own bar on the phone and in the report.
- **Mound groups:** the pimple-field penalty fades out when the neighbouring rises have a median height above 0.5 to 0.65 m, so a group of taller built mounds is not treated as a pimple field.
- **Checked on public parks other than Spiro** (saved 1 m lidar; grids and coordinates stay out of git): Mound City group's enclosure mounds went from 55 to 67 with a pimple flag to 87 to 96 with none; Moundville's platform mounds come through the large pass at 92 to 97; the Spiro road bumps fell from 93, 90 and 76 to 68, 65 and 51; the Spiro pimple fields stay down.
- **Not done:** rows of low uniform mounds (Effigy Mounds) still read like a pimple field. Bumps beside private or facility drives that the Census does not map are not caught. The thresholds come from five parks, not a labelled test set.
- **Ring ditch taken back out of the score (engine 0.7.1):** Colin's 0.7.0 rescan of Spiro put the two ring-ditch rises first and second, and the sheets show a lump in pitted ground by the river bank and a knob in a dug hollow. Across the six saved grids those were the only two rises the bonus lifted, and no known mound gained from it. The dip is still measured and noted in the evidence, without points. Still open: screening rises that sit in pits or rough, dug ground.


## Pits and rough ground (engine 0.8.0, 2026-12-14)

The two poor picks left near the top of the Spiro scan were a knob in a dug hollow and a lump in pitted ground by the river bank.

- **Rise in a pit or hollow:** the ground just outside the rise sits 0.3 m or more below the mean within 36 m, and by at least 40% of the rise's height. Loses 25 points.
- **Pitted or broken ground:** 5% or more of the ground within 60 m lies 0.8 m or more below the mean within 15 m. Loses 15 points, rising to 30 at 15%. One borrow pit beside a rise adds about 1%.
- **On the saved grids:** the two Spiro picks fell from 83 to 58 and 63. Nothing at Mound City, Plum Bayou or among Moundville's platform mounds was marked. At Moundville and Effigy Mounds the rises that were marked sit on ravine and bluff edges; what they are was not checked.
- **Not done:** steep natural ground (ravines, bluff edges) counts as broken ground, so a real mound on a bluff edge would be marked down.


## Large rises held at 70 (engine 0.8.1, 2026-12-14)

In the bulk survey test a 120 m rise scored 92 and ranked fifth, above most small rises, with no score parts to explain it. Large rises (60 to 200 m) skip most of the small-rise checks, so their score now stops at 70 and the evidence says so. Their order among themselves below 70 is unchanged. Not done: a real breakdown or look-alike checks for large rises.

## Shared footprints and cores (engine 0.9.0, 2026-12-14)

The first benchmark run (`docs/bench.md`) showed engine 0.8.1 finding only 17 of 42 labelled mounds at three public sites. Tracing each miss gave two causes in how a rise's footprint is drawn.

- **Shared footprints:** mounds built close together stand on ground that never drops back to the level around the group, so the whole group was one wide rise. The rise layer is now also walked from the top down, and where two patches that each stand 0.4 m clear meet, both are cut at the saddle and judged on their own, with height measured from the saddle.
- **Cores:** a mound with a thin apron or a low tail (an old wall, a field edge) was traced with it, which spoiled its roundness, size and centre. Where the ground joined to the peak above 15% of its height is under 45% of the footprint, that core is the rise.
- **On the benchmark:** 31 of 42 labelled mounds score 50 or more (was 17), with background possibilities unchanged (9.0 per km2 at 50+, was 8.7; 3.3 at 70+, was 3.4).
- **Tried and dropped:** sparing tall look-alike groups from the pimple mound penalty brought back five more Mound City mounds but raised background by 1.1 to 9 per km2 depending on the band.
- **Not done:** eleven labelled mounds are still missed. Three at Mound City are marked down as look-alikes or a pond dam, one is joined to the enclosure wall, and most of the rest are Moundville platforms held back by the large-rise limit of five per scan or marked as pond dams.

## Height ramp to 1 m (engine 0.9.1, 2026-12-14)

A 1,000 km2 scan on 0.8.1 gave 74 possibilities at 90 or more, nearly all 5 to 15 m across and under 1 m high with no look-alike flag. On the benchmark the clearest difference between labelled mounds and background rises is height: background rises sit mostly at 0.4 to 0.7 m, labelled mounds at 0.8 m and up.

- **Change:** the height part of the score reaches full marks at 1 m instead of 0.5 m.
- **On the benchmark:** all 31 labelled mounds that scored 70 or more still do; background at 70+ falls from 3.3 to 1.7 per km2 and at 80+ from 1.0 to 0.3.
- **The cost:** a real mound under 1 m scores up to 10 points lower. The labels are mounds picked by eye at public parks, which are taller and better kept than a ploughed-down mound, so the benchmark cannot show how many low mounds this pushes down.

## Mounds beside ponds, and more large rises (engine 0.9.2, 2026-12-15)

Tracing the Moundville platform mounds the benchmark still missed: three sit 3 to 6 m from a mapped pond (the site's borrow pits hold water and are on the USGS pond map) and lost 50 points as "Pond dam or spoil"; one more is a large rise that lost the same and then fell outside the five large rises a scan lists.

- **Pond check:** counts in full for a rise with roundness of 45% or less and not at all from 65%.
- **Large rises:** up to 12 per scan, was 5.
- **On the benchmark:** 35 of 42 labelled mounds score 50 or more (was 31); background is unchanged apart from one more rise at 50+.
- **The cost:** a round spoil heap beside a pond is no longer marked. The background areas hold 133 pond-marked rises, 39 of them round; clearing those added six to the list at 30+ and one at 50+.
- **Not done:** one platform is marked "Pond dam" because a drainage channel runs beside it, and the largest (172 m, ragged outline) still takes the full pond penalty. Three Mound City mounds and one at Spiro are still missed.

## Large mounds on shared ground (engine 0.9.3, 2026-12-15)

The benchmark grew to 69 labelled mounds at seven sites (Cahokia, Etowah, Ocmulgee and Angel Mounds added) and 36.9 km2 of background. On it, 0.9.2 kept 52 mounds at 50 or more. Nine of its seventeen misses were large mounds standing on shared raised ground, traced as one rise 230 to 510 m across and dropped by the 200 m limit.

- **Change:** the large pass now takes the core of a spread footprint and the separate parts of a joined rise, as the small pass has since 0.9.0.
- **On the benchmark:** 59 of 69 labelled mounds score 50 or more (was 52) and 54 score 70 or more (was 46); background goes from 5.5 to 5.6 per km2 at 50+ and is unchanged at 70+.
- **The cost:** three more background rises at 50+, all in one area. A natural knoll standing on a broader swell is now listed as a large rise where before the pair was dropped as too wide.
- **Not done:** Monks Mound (about 290 m across) is over the size limit. Three more Cahokia mounds, three at Mound City, one each at Moundville, Spiro and Angel are still missed.


## Side slope of a split-off large mound (engine 0.10.1, 2026-12-15)

Tracing the Cahokia mounds 0.9.3 still missed: a 2.3 m mound on the platform beside Monks Mound was split out correctly, but its side slope read 0% and it was dropped as too gentle.

- **Cause:** the slope is averaged over the ground between 20% and 80% of a rise's height. For a part split from a joined rise that band was counted from the foot of the whole rise, not from the part's own foot, so a part standing on high shared ground had no cells in the band.
- **Change:** a part remembers the level of its foot and the band is counted from there.
- **On the benchmark:** that mound is now listed, at 41. No labelled mound crosses 50. Background goes from 5.7 to 5.8 per km2 at 50+ and from 1.4 to 1.5 at 70+ (about four rises).
- **Other Cahokia misses:** one is a broad low rise (1.8 m, 8% side slope) that scores 27 as a large rise; Monks Mound is over the 200 m limit.

## Water and pads near a rise (engine 0.10.2, 2026-12-15)

A hand review of a long area scan (engine 0.8.1) found that pond-shore spoil and pond dams were the most common reject, and that several picks stood beside oil-field pads. The pond check only looked 8 m out (15 m for mapped ponds), and the pad rule only judged the rise itself.

- **Spoil near a pond (`pond-near`):** level water in the lidar, or a mapped NHD pond or reservoir, 8 to 80 m from a rise's foot takes up to 15 points (`POND_NEAR_WEIGHT` 0.15), falling to nothing at 80 m (`POND_NEAR_REACH_M`). It uses the same roundness scale as the pond check, so a round rise loses nothing, and it never adds to the pond check's own penalty.
- **Beside a pad (`pad-beside`):** a rise that is not pad-shaped itself loses 25 points (`PAD_BESIDE_WEIGHT` 0.25) when a flat square rise under 1 m high and at least 10 m across lies within 30 m of its foot. Pads 1 m or taller are left alone, so a platform mound in a group is not taken for one.
- **Tests:** `tests/scan/nearby.test.ts`, on made-up ground.
- **On the benchmark** (run 2026-12-16 with 0.10.3, against 0.10.1): see the 0.10.3 entry below.
- **Not done:** round tank batteries and cattle feeders are not pads to this check. A well record within reach is still handled only by the well check.

## One rise, one listing (engine 0.10.3, 2026-12-15)

The engine review found rises listed twice (four at Moundville). The whole-rise pass and the split pass both trace the same rise, at two slightly different sizes, and both copies reached the list. On the Spiro test tile a 25 m rise scoring 74 also appeared as a 49 m rise scoring 49, 8 m away.

- **Change (`dropRepeats`):** within each pass (small rises, large rises), a rise whose centre lies inside the smaller one's own radius of a better-scored rise is dropped. Scores do not change; only the repeat leaves the list, which frees its slot for the next rise.
- **Not merged:** a small rise and a large rise are never treated as one, so mounds standing on a platform stay listed beside it. Ridges are untouched.
- **Tests:** `tests/scan/pipeline.test.ts` (Spiro tile, platform with mounds, the rule itself).
- **On the benchmark** (0.10.2 and 0.10.3 together against 0.10.1, run 2026-12-16): mounds at 70+ 60 to 58, at 50+ unchanged at 75; background per km2 4.7 to 4.4 at 50+ and 1.3 to 1.2 at 70+. Two labelled mounds lost their 70+ standing (74 to 66 and 70 to 68) and two that scored under 50 are now missed. Both regain 70+ in 0.11.0.

## Score fixes, D1 (engine 0.11.0, built 2026-12-15, benchmark run 2026-12-16)

Design: `docs/superpowers/specs/2026-12-15-score-fixes-design.md`. Plan: `docs/superpowers/plans/2026-12-15-score-fixes.md`. From the engine review of 2026-12-15.

- **Duplicates:** two listed rises sharing more than half of the smaller one's footprint are one rise; the higher score is kept (on a tie, the larger footprint), across the small and large lists, before either is cut.
- **Seen at scales:** read at R, 2R and 4R (R half the rise's width, at least 5 m), as the mean over the rise's core of ground minus the box mean, still against 0.25 m. Made-up 1 m domes 6 to 60 m across read 3 of 3; level and gently rolling ground read 0.
- **Slopes: dropped.** A second trace on ground minus its 50 m mean, with heights measured above a fitted plane, was built and benchmarked, then taken out (Colin, 2026-12-16). It found hundreds of natural knolls (background at 70+ went from 2.6 to 9.4 per km2), gained only 3 labelled mounds at 70+ and dropped one tall mound from 96 to 51. A slope fix needs a stricter test for knolls and is left for later.
- **Height marks:** full from 1 to 8 m, none from 12 m. The large pass is unchanged.
- **Speed:** `npm run bench -- measure` (new; a fixed 2000 x 2000 grid of made-up ground) runs at about the 0.10.1 time, because the flipped-terrain fill now uses reconstruction by erosion instead of a heap (same results) and the flow flood a leaner heap. Peak memory is about 15% higher.
- **Benchmark against the labels** (96 labelled mounds at 18 public parks, 60.8 km2 of background, labels rebuilt from the mound list on 2026-12-16 and kept off git):

  | Engine | Mounds at 50+ | at 70+ | at 80+ | Background per km2 at 50+ | at 70+ | Separation |
  | --- | --- | --- | --- | --- | --- | --- |
  | 0.10.1 | 75 | 60 | 26 | 4.7 | 1.3 | 70% |
  | 0.10.3 (main before this) | 75 | 58 | 26 | 4.4 | 1.2 | 69% |
  | 0.11.0 (fixes 1, 2 and 4, on 0.10.3) | 78 | 69 | 42 | 6.3 | 2.6 | 70% |

  Against 0.10.3 no labelled mound loses its 50+ or 70+ standing; one that scored 38 is now missed. Background at 70+ rises by 1.4 per km2, past the design's 0.2 gate; Colin accepted that for the extra mounds at 70+ (2026-12-16). Almost all of it comes from the scale fix.
- **Two duplicate rules:** 0.10.3's `dropRepeats` (centre inside the smaller rise, within one pass) still runs after the shared-footprint rule, which works across passes.
- **Platform mounds (0.11.1, 2026-12-16):** in 0.11.0 a small mound standing on a large platform shared all its cells with it, so only the higher-scoring of the two was listed, often the mound, with the platform lost. Colin chose to keep both: the shared-footprint rule now runs within each pass only, as `dropRepeats` does. On the benchmark nothing else moved at 70+; one labelled mound on a platform, missed in 0.11.0, came back at 48.
- **Not done:** real score parts for large rises (and dropping the cap at 70), and the handoff's wider set of synthetic shapes as permanent tests, are outside this design.

## Sameness: wide pimple mound fields (engine 0.12.5, 2026-12-17)

- **Why:** in the Poteau and Fourche Maline runs (2026-12-17, engine 0.12.4, 683 tiles), almost every top small pick was a round rise 26 to 46 m across and about 1 m high in a pimple mound field, scored 90+ with no look-alike. The crowd check missed them twice over: they are wider than `FIELD_MAX_DIAM_M = 30`, and their close neighbours have a middle height of 0.6 to 0.7 m, where the crowd check fades out to spare mound groups. On the NAIP aerial photo, P1 #1 sits among dozens of identical round patches in one pasture.
- **What:** the sameness check from the Oklahoma shapes design (Part 2), with its thresholds set from tonight's picks and six public parks instead of the design's starting values. For a small rise up to `SAME_MAX_DIAM_M = 50` across and `SAME_MAX_HEIGHT_M = 1.5` high, count rises from `SAME_FROM_M = 150` to `SAME_TO_M = 400` m away that are 0.5 to 1.5 times as wide and at least 0.4 times as tall (every rise down to 0.25 m, the crowd check's list). `SAME_MIN = 25` or more adds the pimple-field penalty, 0.25 rising to 0.4 at `SAME_FULL = 60`, with the line "<n> similar rises 150 to 400 m away". It sits beside the twin and crowd checks; the largest of the three counts.
- **Why a ring and not a circle:** counting close in (as the design had it, within 300 m) cannot tell Mound City from a pimple field: both have 10 to 15 alike within 150 m. What differs is further out. A mound group ends and a pimple field goes on. On 1 m lidar, the Poteau picks had 26 to 96 alike in the ring; the top built mounds had at most 14 at Mound City and fewer at Spiro, Moundville, Plum Bayou, Lizard Mound and Effigy Mounds North Unit.
- **Checked here (not Colin's labelled set):** 2026-12-17 on 1 m lidar round four Poteau picks (1.4 km windows) and six public parks. Poteau background per km2 at 50+ 11.9 to 4.4, at 70+ 4.0 to 1.0, at 80+ 1.8 to 0.2. P1 #1 95 to 55, P1 #7 93 to 61, P1 #3 94 to 68, P3 #2 92 to 52. No pick at any of the six parks changed score (169 picks at 30+). Time on the 2 km synthetic grid is unchanged (about 3.5 s both).
- **Still to run before merging:** the full labelled benchmark on the Mac (`npm run bench -- run 0.12.5`, then `compare` against the last saved run). Mound groups in the labelled set that sit inside wider low-rise ground are the risk to watch.
- **Not in it:** P3 #1 (score 98), a 64 by 42 m flat pad 1.7 m high that the aerial photo shows under buildings and vehicles in a working yard, is unchanged. Square corners were tried in 0.12.2 and hit known mounds about as often as look-alikes; its rectangularity (0.89) is above every Moundville platform measured here (0.59 to 0.83), but one pad is not enough to set a rule. It waits for the label-trained well-pad check. Groups (the rest of Part 2) are not built.

## Lumpy surfaces: bales, brush and rubble (engine 0.12.4, 2026-12-17)

- **Why:** in the Illinois River scans (2026-12-16, engine 0.12.3, about 814 km2), the top picks were mostly small round piles 8 to 15 m across and 1 to 2.5 m high in pastures and farmsteads: bale stacks, brush or cedar piles and fill. They score 90 or more because they are round, dome-shaped and seen at all three scales.
- **What:** `src/scan/texture.ts` reads the raw lidar on the body of each small rise (cells at least a quarter of its height above its foot) and compares every cell with the least-squares quadratic through its 5 x 5 window, so a dome's own curvature is not counted. The texture is the median difference times 1.4826. From `TEXTURE_FROM_M = 0.025` it takes up to `TEXTURE_WEIGHT = 0.35`, in full at `TEXTURE_FULL_M = 0.05`. Look-alike "Bales, brush or rubble pile", kind `rough-surface`, with the texture in the evidence. Small rises only; large rises and ridges are not read. Unlike the rough-surface flag tried for interpolated lidar in 0.12.2, this reads lumps on the rise itself, not the ground around it.
- **On the benchmark against 0.12.3** (96 labelled mounds, 60.8 km2 background): no labelled mound's score changes; background per km2 at 50+ 5.6 to 4.9, at 60+ 3.7 to 3.1, at 70+ 2.1 to 1.7, at 80+ 0.7 to 0.5, at 90+ 0.1 both; separation 76% to 77%. Every labelled mound under 40 m across reads 2.2 cm or less.
- **On the Illinois picks** (500 m windows round 14 reviewed picks): 11 of 12 piles fall from 76 to 95 down to 44 to 68; one beside a row of piles at a building pad falls 93 to 80; a brush-row pile stays at 93 (texture 2.5 cm). The flat-topped oblong near the Arkansas (95) and a farmstead dome (85) are unchanged.
- **Cost:** none measurable on the 2 km synthetic grid (about 2.4 s both).
- **Not in it:** ponds whose water the lidar fills as tilted triangles (not hydro-flattened) are still missed by the pond check, which wants a level surface; loosening the tilt check also took in smooth fields. Rows of piles along a field or pad edge are not yet read as a row.

## Training labels (2026-12-16)

- **Design:** `docs/superpowers/specs/2026-12-16-training-labels-design.md`.
- **Reject reasons:** "Well pad or tank site" (`well`) and "Mine waste" (`mine`) added after "Pad or building". One list in `mcp/decisions.ts`; the report uses the same list.
- **Setting facts:** every pick now carries `setting` (`wells_300m`, `well_m`, `mine_m`; `src/scan/setting.ts`), saved with the candidate and written to `review.json`. Counts and gaps only, no positions or names. No score changes; the engine version stays 0.12.3.
- **Next:** Colin reviews about 150 picks (top 25 at Picher, Glenn Pool, Drumright and Custer, top 50 of the Osage Hills rerun), then the well-pad check is built from those labels.

## Mine waste check (engine 0.12.3, 2026-12-16)

- **Why:** in the 2026-12-16 look-alike sweep (engine 0.12.1), the Picher (Tar Creek) chat piles scored 84 to 96 with no flag; 18 of the 24 best picks there sit on or within 30 m of a USGS-mapped tailings or mine dump outline.
- **What:** `src/scan/mines.ts` reads the USGS prospect- and mine-related features (USMIN WFS, polygons: tailings, mine dumps, strip mines, pits, disturbed ground) for the scan box only, like the well lookup. A rise on such an outline or within `MINE_REACH_M = 30` of it loses `MINE_WEIGHT = 0.5`, look-alike "Mine waste or tailings", with the map named in the evidence. It applies to small and large rises. A failed lookup gives none, and the scan goes on by shape alone. The phone worker, the connector's tile scan (skipped check `mines`) and the benchmark (`fetch` adds mine outlines to saved lookups) all pass it.
- **Checked on real lidar (2 km windows, scored with and without the outlines):** Picher background at 50+ 79 to 33, at 70+ 32 to 12, at 90+ 5 to 0. Cahokia, Moundville, Pinson, Newark, Ocmulgee (Lamar unit) and Mound City unchanged. At Aztalan three rises inside a gravel pit on the 1959 Jefferson map, about 800 m north of the park, dropped (68 to 18, 62 to 12, 55 to 5). Glenn Pool and Drumright unchanged (no mapped mine ground). None of 30 mound parks checked has mapped mine ground within 800 m of the park.
- **Still to run:** the full labelled benchmark on the Mac (`npm run bench -- fetch`, then `run`), which adds mine outlines to the saved lookups without downloading the lidar again.
- **Not in it:** the oil-field bumps at Glenn Pool and Drumright (8 to 22 m, scoring 81 to 93). Their nearest state well records are 44 to 400 m away, past the 30 m well reach, and Spiro's centre is 68 m from a well, so widening the reach was not tried. They need reviewed rejects first.

## Pond spoil, ring hollows and scan files (engine 0.12.2, 2026-12-16)

- **Pond check:** reach from 8 to 12 m, and a rise under 1.5 m tall beside a pond is marked however round it is. The water-further-out check still fades from 8 m.
- **Ring hollow:** a ring with no gap scores 6 points again, with the flag `ring-hollow`, since cattle wear the same ring round a feeder or bale.
- **Scan files:** candidates.json saved best first with its rank; tiles still unread at the end get one more pass after a minute; elevation below -500 m is no-data, so an older survey fills it.
- **Benchmark against 0.12.1** (96 labelled mounds, 60.8 km2 background): no labelled mound's score changes; background per km2 at 50+ 5.7 to 5.6, at 70+ 2.2 to 2.1, at 90+ 0.2 to 0.1; separation 76% both.
- **Tried and not adopted:** straight edges, square corners and edge squareness near pads; mapped-road distance and alignment for corridors; a width-aware height ramp; a rough-surface flag for interpolated lidar. Each hit known mounds about as often as look-alikes.

## Scales mark and large rises (engine 0.12.1, 2026-12-16)

Follows D1 (0.11.0) and milestone 1 of the Oklahoma shapes (0.12.0). Two pieces of the closed PR 95 that `main` did not have.

- **Scales mark 0.35 m** (`scales.ts`, was 0.25 m). With size-tied radii 0.25 m lifted ordinary ground as well as mounds. Colin chose 0.35 m from the benchmark trade-off on 2026-12-16 (0.25 m, 0.35, 0.50 and 0.65 were compared; 0.50 and up dropped labelled mounds below 70).
- **Large rises without the cap of 70** (`large.ts`): the same weights as before (steep 0.4, tall 0.3, compact 0.15, dome 0.15), and score parts for the candidate sheet (steep, tall, compact, dome match, platform). The platform part is drawn but weighs 0: taking 0.2 for it, as the Mac branch first did, took four round large mounds from 70 to 58 to 63. Reports read a large rise's parts as large (`smallParts` in `mcp/klss.ts`), so small-rise criteria and bars skip it as before, and R1 asks for 1 to 8 m.
- **Benchmark against 0.12.0** (96 labelled mounds, 60.8 km2 of background):

  | Score | Mounds kept | Background per km2 |
  | --- | --- | --- |
  | 50+ | 79 to 79 | 6.4 to 5.7 |
  | 60+ | 76 to 76 | 4.7 to 3.8 |
  | 70+ | 70 to 70 | 2.6 to 2.2 |
  | 80+ | 43 to 53 | 0.8 to 0.8 |
  | 90+ | 28 to 40 | 0.2 to 0.2 |

  Separation 71% to 76%. No labelled mound loses its 50+ or 70+ standing. All the background change is in the mound kind (70+: 2.49 to 2.01 per km2); large, platform and ridge are unchanged.
- **Not in it:** the slope trace (dropped on #87; a version that used the plane height only where the ring fits it to 0.1 m added about 0.2 per km2 at 70+, and stays out unless Colin asks for it).

## Survey folders (built 2026-12-15, Mac connector)

Design: `docs/superpowers/specs/2026-12-15-survey-folders-design.md`. Plan: `docs/superpowers/plans/2026-12-15-survey-folders.md`.

- A survey's area scans live inside its folder at `surveys/<id>/areas/`, so the top of the reports folder holds only lone scans and a few fixed folders.
- Archiving a survey is one folder move to `Archive/surveys/<id>/`.
- Area scans that older builds left at the top level (or in `Archive/`) move into their surveys at every connector start, by rename only. A scan whose new place is taken is left where it is and named in the log.
- Job ids, survey ids, tool names and tool inputs are unchanged.
- **Not done:** a batch of related lone scans is not grouped; a `scans/` folder for lone scans is a later candidate. A connector build from before this change must not be run against a migrated folder.

## Bulk survey import (built 2026-12-14, Mac connector)

Design: `docs/superpowers/specs/2026-12-14-bulk-survey-import-design.md`. Plan: `docs/superpowers/plans/2026-12-14-bulk-survey-import.md`.

- One `.json` or `.geojson` file with up to 1,000 areas (centre and radius, box, or outline) is checked and queued from Claude Desktop with `import_survey`. A preview shows usable areas, rejected ones with reasons, tiles and time before anything starts.
- Each area is an ordinary connector scan job that follows the area's outline. Two areas run at a time; the survey carries on after a restart.
- `survey_candidates` gives one ranked list across all areas and saves `survey.md`.
- The file is only read on the Mac. Nothing changed in the phone app or the database.
- **Not done:** the phone app cannot import a file. 1 m lidar coverage is not checked before scanning. There is no combined interactive report or overview map across areas, only per area.

## Reports library (2026-12-14)

The connector keeps the reports folder in order: an index page, archive, restore and delete tools, and a review file with no locations. Design in `docs/superpowers/specs/2026-12-14-reports-library-design.md`.

- Not done: a survey's area scans still sit beside the other scan folders on disk (the index groups them); the review file is written on request, never sent.

## In-app safeguards removed (2026-12-15)

Design: `docs/superpowers/specs/2026-12-15-remove-safeguards-design.md`.

- **Removed:** the first-launch "I understand" screen, the field notice before My location, the privacy warning on the export sheet and the per-find "possibility" line in exported KML, and the law and "possibility" banners on the candidate, find, notebook, hunts, point cloud and profile screens.
- **Kept:** the sign-in, owner-only RLS, the private `find-snapshots` bucket with signed URLs of at most 1 hour, no automatic sending, the Laws and reporting sheet in Settings (opened by hand), and the scan engine's own evidence text.
- **Not changed:** the Claude Desktop connector (`mcp/`) keeps its own wording and law notes. No app lock was added.

## Desktop controls (2026-12-15)

Design: `docs/superpowers/specs/2026-12-15-desktop-controls-design.md`. Nothing new is fetched; no CSP change.

- **Aerial slider:** Layers has an "Aerial opacity" slider (0 to 100%) for the existing USDA NAIP layer. Above 0 turns the layer on; 0 turns it off and keeps the remembered value, which is saved in local prefs and used again by the A key and the next visit.
- **Zoom buttons:** plus and minus under the rail on a wide screen with a mouse (`min-width: 768px` and `pointer: fine`). Compass still resets north.
- **Keys** (plain map only: ignored while typing, with Ctrl, Meta or Alt held, or while a sheet or page is open): `+` and `-` zoom, arrow keys pan, `A` aerial on or off, `L` layers, `N` notebook, `S` scan. Escape closes a sheet.
- **Scale bar:** metres and feet and miles, bottom right, wide screens only. Rail buttons have hover labels.
- **Side panel:** at `min-width: 1100px` with a mouse, sheets dock at the right (420 px) instead of covering the map; the map stays usable beside them and the controls move clear of the panel. Below that, sheets stay bottom sheets. Full-screen pages still cover the map.
- **Not done:** a draggable lidar-versus-aerial compare divider.

## Aerial year pick (2026-12-15)

- **Aerial year:** Layers has an "Aerial year" row under Aerial photos: Newest, or 2023. The newest photos still come from the USDA FPAC service, which holds only the newest year. A picked year comes from the Microsoft Planetary Computer NAIP collection, where Oklahoma 2023 is 0.3 m (2025 is 0.6 m). Picking a year turns the layer on. The pick is not saved between visits.
- **How:** the app registers a search for the year (`POST .../mosaic/register`) and draws the returned mosaic as `{z}/{x}/{y}` tiles. The id is made per request and appears to expire after about a day, so it is registered while the app runs, again after 12 hours, and never saved. If the service does not answer, the newest photos stay on screen and Layers says so; it asks again after 30 seconds.
- **Privacy and CSP:** the service sees the tiles for the area on screen, as the other context layers do. The existing CSP already allows `https:`; no change.
- **Adding a year:** add it to `NAIP_PICKS` in `src/map/contextLayers.ts`. Checked live for Oklahoma: 2023 is 0.3 m, 2019 and 2021 are 0.6 m, 2010 to 2017 are 1.0 m. The USGS NAIP Plus service was checked and only has Oklahoma 2021, so it is not used.

## Own point cloud (2026-12-15)

- **What:** Layers has a "My point cloud" section. Choose a COPC file (`.copc.laz`) from the phone or computer, and the map draws a dashed outline where it lies, with Fly to file and Remove. The 3D view gets a Source switch (3DEP or My file), shown once a file is chosen, and a Choose a file button of its own. The 3D view opens on the file when the spot is inside it, and on 3DEP otherwise. The info line reports points, file name, points per square metre, ground share and the 150 m box.
- **How:** the file is read in place with `File.slice` byte ranges inside the point-cloud worker: the header, the projection WKT, then only the hierarchy nodes that touch the box. The coordinate system comes from the file's own WKT through proj4 (any projected system, metres or US feet; geographic or missing is refused). The result is the same `PointSet` the 3DEP path uses, so colours, slice and exploded view are reused. Same 150 m box and 600,000-point cap.
- **Privacy:** nothing is uploaded, stored or sent. The `File` lives in a module variable; the store holds only the name, outline and header facts. It is forgotten when the app closes, so it is picked again each visit.
- **Checked on real data:** the 1.9 GB Quirigua drone file (165 million points, UTM 16N). The outline lands at 15.2705 N, -89.0399 W. The 3D view at the file centre showed 538,822 points, 503 points/m2 and 12% ground in the box, which matches an independent count of the same box (502.9 and 12.4%). The reads stayed on the device. About 37 s in a software-rendered desktop browser for 11 million points in the box; a phone may be slower.
- **Limits:** COPC only. A Web Mercator (EPSG:3857) file is read as ground metres, so its box and density are off by about 1.2x at 36 N. Plain LAS and LAZ is the next milestone (needs a pass over the whole file). A file whose classification is mostly unclassified shows a low ground share. The iPhone file picker was not tested; the input uses `accept=".laz"`, so if iOS greys files out, drop the attribute.
- **Not done:** drone DEM (GeoTIFF) as a terrain view; keeping the file between visits.

## 2025 lidar, USGS D25 (2026-12-15)

Design: `docs/superpowers/specs/2026-12-15-d25-lidar-design.md`. Plan: `docs/superpowers/plans/2026-12-15-d25-lidar.md`.

- **What:** the 3D view gets a third Source, "2025 lidar", offered only where the USGS project OK_ArkansasCacheLCimarron_D25 reaches (Muskogee to Cherokee, the Spiro and Poteau area, Lawton, Woodward and Alva; not Tulsa, Oklahoma City, Bartlesville, Stillwater, Enid, Ada or Idabel). The row shows 3DEP, 2025 lidar and My file as they apply. The page still opens on 3DEP, or on My file when that covers the spot; 2025 lidar loads only when tapped. Same colours, slice, exploded view and density line (`n points · USGS D25 2025 · density points/m2 · ground% ground · 150 m box`).
- **Why:** about 3.4 times the ground points of the 2016 data near Muskogee (10.9 against 3.2 ground points per m2; 78% against 61% of 1 m cells with a ground return), ground heights within about 20 cm.
- **How:** a committed run-length table of the 78,730 published tiles (`src/pointcloud/d25Coverage.ts`, made by `scripts/build-d25-coverage.mjs` from the public tile lists) lets the phone work out which 2000 ft tiles a box touches, so nothing about the spot is sent. One narrow function, `api/d25-tile`, streams a single tile from the USGS host: block 1 to 6, tile in the table, redirects refused, nothing cached, and only for a signed-in user (Supabase access token checked, no secret key). The worker reads each tile whole, one at a time, with laz-perf, keeps the points in the box, and converts feet to metres from the tile's own projection text.
- **Checked on real data:** the real Muskogee tile (24.5 MB) through the reader in Node and in a 390 x 844 browser with the real worker: 407,074 points in the 150 m box, 18 points/m2, 59% ground, edges at exactly 75 m. The relay and its sign-in check were tested against fakes only.
- **Open risk, check on the preview:** whether Vercel streams 24 MB tiles inside its time and bandwidth limits on this plan (`maxDuration` is 300 s, as for hunt-work, and must stay at or above the phone's 120 s wait). Sign in on the preview, open a 3D view near Muskogee, choose 2025 lidar. Also open one near Spiro, around 35.27 N, -95.26 W, where north and south tiles meet (checked on real tiles: the block 3 sliver there adds about 0.6% extra points). A box over a tile corner needs up to four tiles (about 100 MB).
- **Limits:** terrain views (relief, sky view, contours) are unchanged, because USGS has not published a 1 m DEM for D25. Progress counts tiles, not bytes inside a tile. No tile cache, so each view downloads its tiles again. If any tile fails after one retry the read fails (it never shows a thinner cloud with a wrong density).
- **Also fixed:** a source switch or leaving the 3D page now stops a running read (3DEP, own file and 2025 lidar), which closes the old "stale read keeps running" note from the own point cloud review.
- **Not done:** the other D25 uses (a 1 m DEM from the points), other USGS projects, and tile caching.

## Mound pins with 3D (2026-12-15)

Design: `docs/superpowers/specs/2026-12-15-mound-pins-3d-design.md`. Plan: `docs/superpowers/plans/2026-12-15-mound-pins-3d.md`. File format: `docs/mound-list.md`.

- **Mounds are ordinary known sites.** A row per confirmed public mound, owner-only as before, so the map pins, the sheet and Scan accuracy already cover them. Mound positions are never committed.
- **3D from a pin:** the known-site sheet has a `3D` button on a saved site whose `precision_m` is 15 or less. The box is the site's size times 1.6, held between 150 m and 600 m (150 m when the size is unknown). The slice slider and the info line follow the box that was read.
- **Engine result:** two new columns, `engine_score` and `engine_version` (migration `20261215_known_site_engine.sql`). The sheet shows `Engine <version> · found · score <n>` or `Engine <version> · missed` from the version stored with the result. Scan accuracy refreshes both after each test site it scans.
- **Import updates by `ext_id`:** a repeat import updates the saved rows and adds only new ones; the engine columns are read from the file.
- **Profile link:** `US-nnn:<suffix>` rows link to their park's profile, and the profile shows "Mounds on the map" when signed in and the park has mound pins.
- **Not done:** the mound list itself (made on the Mac by Claude in the chat app), saved point clouds for offline use, and a found or missed mark on the map pin.

## Earthworks mound pins (2026-12-15)

Handoff task C1. Design: `docs/superpowers/specs/2026-12-15-earthworks-mound-pins-design.md`. Plan: `docs/superpowers/plans/2026-12-15-earthworks-mound-pins.md`.

- **Town marker:** a park's generalized town marker is left off the map once any known site carries its id, bare or with a mound suffix (`US-001:a`). The mound pins then stand for the park. Signed out, nothing changes.
- **Mounds section:** signed in, a park with mound pins leads its page with a Mounds list in reading order (Mound 2, Mound 10, Mound A, Mound B, Mound B1): name, kind, size and the engine result. An exact row opens that mound in 3D; a town-level row lists without 3D. The list folds after 12 behind `Show all`. `Mounds on the map` is the section's one accent button, and the town-marker section is left out. Pins that load after the page opened appear in place.
- **Back from 3D** returns to the park page it was opened from.
- **Minimal profiles:** a park added by the mound research gets a minimal profile in the existing data shape (see `data/earthworks/README.md`). Kolomoki (`US-020`) is the first, with a town-level marker at Blakely, GA.
- **Not done:** the mound list itself and the other new parks' profiles (data, made in the chat app).

## Known sites list (2026-12-15)

- **The list:** Settings, Known sites, List opens `#/known`: every saved known site by name (numbers in order, so Mound 2 comes before Mound 10), with kind, town and state, size and the engine result. A search box narrows it by name, town, state, kind or `ext_id`.
- **Tap a row:** goes back to the map, flies to the site at zoom 17 and opens its sheet, so 3D, View profile and Delete are one tap away.
- **Private:** it reads the signed-in list already in memory and shows a sign-in line when signed out. Nothing new is stored or sent.
- **Not done:** sorting by anything but name, and filters (test sites only, missed by the engine).

## Live survey map (2026-12-15, Mac connector)

Design: `docs/superpowers/specs/2026-12-14-live-survey-map-design.md`. Plan: `docs/superpowers/plans/2026-12-14-live-survey-map.md`.

- **What:** `open_live_view` opens a page on Colin's Mac that shows a running scan or bulk survey filling in tile by tile, with the possibilities found so far, and Pause and Resume (the existing cancel and resume). The connector gains a small `node:http` server, started on the first use (or at connector start when the live view was used before and a scan resumed), that serves the page, a Server-Sent Events feed and saved tile hillshades.
- **Privacy:** the server listens on `127.0.0.1` only. Every request needs a random token and a `127.0.0.1:<port>` Host header, and POSTs only from its own page. The page loads nothing from the internet and is never sent latitude or longitude, only positions projected into 0..1 page units. The reports index links the live view of a running scan or survey once the server is up.
- **Time running:** the top row shows how long the scan or survey has run since it last started or resumed. The connector sends a length of time (never a clock time) and the page counts on from it; Pause keeps the last value on screen, and Resume starts again from zero. A page opened while paused or finished shows nothing.
- **Not done:** checking it in a browser on the Mac (Task 7, Colin's). The port and token are kept in `~/.klidar/live-view.json` (0600; a new token at the first start after 30 days or when the saved port is taken), so a page left open across a restart shows "Connector stopped" and reconnects by itself once the scan is running again.

## Scan report and showcase (built 2026-12-15, Mac connector)

Design: `docs/superpowers/specs/2026-12-15-scan-report-design.md` (approved by Colin 2026-12-15). Plan: `docs/superpowers/plans/2026-12-15-scan-report.md`. All four milestones are built; how to use them is in `docs/mcp.md`.

- **What:** one look for every scan, survey and chat-made result. The report is a map and ranked list with an aerial slider over the lidar, and Keep, Not sure and Reject with reject reasons. A showcase page is built from the kept picks, with an aerial swipe, the 3D point view and a print version.
- **How:** `write_report` writes one self-contained file as a read-only snapshot. `open_report` opens the same page through the live view's page server, where decisions are saved in the scan's folder (`decisions.json`, keyed by the pick, not its rank) and any pick loads on demand. `write_showcase`, or BUILD SHOWCASE on the served report, writes `showcase.html` and replaces hand-built result pages.
- **Surveys:** the three tools take a `survey_id` in place of a `job_id`. The survey report opens with the tiles scanned and one bar per area, then the survey map and one ranked list across every area. A decision is saved in the folder of the area scan the pick belongs to, so it also shows in that scan's own report.
- **Point clouds:** the 3D view of the lidar points is in the saved report, the served report, the survey report and every showcase chapter. Points are kept in the scan's `cache/` folder the first time they are read and reused by all of them, so a pick reviewed in the served report keeps its point cloud in the showcase.
- **Lists and the review file:** `list_candidates` and `survey_candidates` show each pick's decision and take a `decision` filter. `review_export` carries decisions and reasons; free-text reasons and notes go only into the named file.
- **Privacy:** the pages load nothing from the internet. The connector asks the USDA NAIP service for aerial photos, the one the app's Aerial photos layer uses. A served page gets positions as page units, and latitude and longitude only when Show coordinates is pressed. Coordinates, the scan or survey name and the lidar project name are left out of the showcase file unless asked for.
- **Not done:** a report, survey report and showcase from a real scan on the Mac (Colin's; everything so far was checked with made-up ground, in tests and in screenshots at 1280 wide and 390 x 844). On a survey whose areas are far apart the survey map is mostly empty ground and can be very tall; worth a look on a real survey before changing it.
- **Later:** a second plan for the closer-look tools: cross-section, sun-angle slider and older aerial years.

## 3D surface and points in every report (2026-12-15, Mac connector)

Handoff tasks A1 to A3. The old "Relief in 3D" (a 56 by 56 grid of flat-shaded quads on a 2D canvas) is gone.

- **Surface:** each pick carries the 1 m ground heights of its whole window (`surface`, centimetres packed as base64, sampled down by whole cells only above 256 a side). The page draws it with WebGL: lit from the north-west as the hillshade is, the rise inside the ring tinted, the ring drawn on the ground, drag to turn and tilt, zoom, a slow turn that stops under reduce-motion. The height exaggeration starts from the rise's own height (x7 under 1.5 m) and is always shown on the view.
- **Both views on every pick:** surface and points side by side where there is room, a Surface / Points / Both switch where there is not. A pick whose points could not be read still shows the surface and says so. Same in the saved report, the served report, the survey report and every showcase chapter (now a full-width 3D row under three squares).
- **One WebGL context:** every view draws through one hidden context and copies its frame, so a twelve-chapter showcase does not run out of contexts. Views off screen do no work.
- **Points:** the reader's early thinning guessed from tile counts that reach well past the box and kept a third to a half of what it could; it now aims four times higher and still thins to the cap (120,000 points, about 1.3 MB of page data at most per pick; the surface is about 70 KB for a 160 m window). The saved report waits 60 s for points and keeps reading the rest in the background, so they are kept for the next report. Why a pick has no points (no cover, files unreadable, too few) goes to the connector's log.
- **Cache:** a served report whose cache predates this reads the surface once and keeps it.

### Report views look pass (A4, 2026-12-15)

- **Opens on the surface:** every pick opens on Surface with the Surface / Points / Both switch on every screen; Both sits side by side from 760 px wide.
- **Raised ground is orange:** #FF8C3C marks raised ground in the points and surface views (a data colour, never a UI accent); lower ground stays blue.
- **Local relief panel:** a fourth square beside the hillshade: ground height against the mean within 15 m after removing the plane of the window, -0.5 m blue to +0.5 m orange, with a key. A plain slope reads as level. Two by two on a phone.

## Oklahoma shapes: platforms, groups and rings (planned 2026-12-15, scan engine)

Design: `docs/superpowers/specs/2026-12-15-oklahoma-shapes-design.md` (approved by Colin 2026-12-15). Plan: `docs/superpowers/plans/2026-12-15-oklahoma-shapes.md`. Milestone 1 built 2026-12-16 as engine 0.12.0; milestones 2 and 3 not built yet.

- **Milestone 1, kind, pad rule and platforms (engine 0.12.0, built and benchmarked 2026-12-16):**
  - Every candidate carries a `kind` (`mound`, `platform`, `large`, `ridge`; `ring` and `group` are named for later milestones), through the scan results, hunt rows, the connector's files and the report. The benchmark prints background per km2 by kind.
  - A rise now measures its length and width on its own axis, its level top, its solidity and how many of eight sides stand clear (`CLEAR_NEAR_M = 2`, `CLEAR_FAR_M = 10`, `CLEAR_SHARE = 0.6`).
  - The pad rule needs a reason: a pad-shaped rise (`PAD_RECT = 0.85`, `PAD_FLAT = 0.5`) is "House or well pad" only beside a state well record, within `PAD_ROAD_REACH_M = 40` of a mapped road, against a bank (`PAD_MAX_CLEAR = 6` clear sides or fewer) or under `PAD_LOW_M = 1` high. Without a reason it says a platform mound and a modern pad look alike there.
  - Platforms: `PLATFORM_MIN_TOP = 0.3`, `PLATFORM_MIN_RISE_M = 1`, `PLATFORM_MIN_CLEAR = 7`, `PLATFORM_MIN_SOLIDITY = 0.85`, `PLATFORM_MIN_SLOPE = 0.15`. A small platform is scored on a flat-top template on its own axes and its solidity; a large one keeps the large-rise score and gains the kind and its level-top line. On the made-up shapes the 69 by 27 by 1.8 m platform scores 100 (flat ground and tilted) and the 61 m square 5 m platform 70 (the large-rise limit), neither called a pad. No threshold moved from the plan's starting values, and no scale fallback was needed.
  - **Cost:** `npm run bench -- measure`, three runs each, alternating: 0.11.0 4153 ms, 0.12.0 4278 ms (middle values; about 1.03 times), peak memory about the same (308 to 360 MB across runs).
  - **Benchmark** (96 labelled mounds, 60.8 km2 of background, against 0.11.1): mounds at 50+ 78 to 79, at 70+ 69 to 70, at 80+ 42 to 43, at 90+ 24 to 28; background per km2 unchanged at 70+ (2.6) and at 50+ (6.4), 0.1 to 0.2 at 90+; separation 70% to 71%. No labelled mound lost ground; 14 gained, most of them platform mounds (up to 12 points). By kind on background (50+ / 70+): mound 5.86 / 2.49, large 0.35 / 0.13, ridge 0.18 / 0.00, platform 0.03 / 0.03. The gate is met.
  - **Not done:** groups and sameness (milestone 2), rings (milestone 3).

- **What:** three new kinds of possibility beside the mound and the winding ridge. A flat-topped rise of 1 m or more is a "Possible platform mound" and is no longer called a house pad without a stated reason (a road, a well record, a bank beside it, or under 1 m high). Several rises of mixed sizes on one level become one "Group of rises". A ditch that follows a circle, closed or U-shaped, becomes a "Possible ring or enclosure".
- **Why:** on clean shapes at published Oklahoma sizes, engine 0.10.1 labels both a 69 by 27 m and a 61 m square platform "House or well pad" (scores 32 and 63), lists none of three ring forms, and gives 1.2 m pimple mounds 90 m apart 97 with no flag.
- **Order:** after the score fixes (engine 0.11.0), three milestones, a PR each: kind, pad rule and platforms (engine 0.12.0); sameness and groups (0.13.0); rings (0.14.0).
- **Gate:** the benchmark against the 0.11.0 run (the score fixes). No labelled mound loses its 50+ or 70+ standing; background at 70+ rises by no more than 0.2 per km2; rings stay under 0.1 and groups under 0.05 per km2 on background. Scan time stays within 1.25 times today's.
- **No database change:** the kind travels with scan results and the connector's files. A saved find or phone hunt row is recognised by its label, so a saved platform reads as "Possible mound".
- **Not in it:** rings ploughed flat (old aerial photos), the slope-proof height dropped from the score fixes, groups across two tiles.
