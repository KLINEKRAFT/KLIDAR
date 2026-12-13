# Fix log

One entry per resolved issue: what changed, why, and how it was checked. Status also lives in `issues.json`.

## Phase 1: critical defects and security (2026-12-12)

| Check | Baseline | After Phase 1 |
| --- | --- | --- |
| Open P1 | 2 | 0 |
| Open P2 | 18 | 16 |
| Unit tests | 648 passing | 647 passing (the proxy tests went with the proxy; 16 tests added) |
| Build | clean | clean |
| Policy violations in the browser walkthrough | no policy | 0 |

### KL-001 · Notebook page, find sheet, export sheet, toasts (P1)

- **Problem:** Sheets and toasts open behind full-screen pages. Tapping a find or Export on the Notebook page appears to do nothing.
- **Change:** z-index: backdrop 16, sheet 17, toast 19 (pages 15, first launch 18, start screen 20, lightbox 30).
- **Why this way:** Smallest change: the sheets were already in the page, only drawn underneath.
- **Files:** `src/styles/base.css`, `tests/ui/stacking.test.ts`
- **Verified:** Test failed first, then passed. Browser (mocked account): find sheet and export sheet opened from the Notebook are on top (elementFromPoint), the toast shows over a page, Layers on the map unchanged. Before: screenshots/33-find-sheet-from-notebook-390.jpg. After: screenshots/after/KL-001-*.jpg.

### KL-002 · api/proxy.ts (P1)

- **Problem:** The GET proxy can serve attacker-controlled HTML from the app origin. Its allow-list includes the shared path-style S3 host, it passes the upstream content-type through, follows redirects and sets no nosniff or sandbox header.
- **Change:** Removed the unused proxy function and the dead viaProxy option.
- **Why this way:** The proxy had no caller (VIA_PROXY was false), so deleting it removes the risk with no feature lost. Hardening it would have kept an attack surface nobody uses.
- **Files:** `api/proxy.ts (deleted)`, `tests/api/proxy.test.ts (deleted)`, `src/map/terrain.ts`, `src/map/map.ts`, `src/offline/areas.ts`, `tests/map/terrain.test.ts`, `tests/deploy/headers.test.ts`, `CLAUDE.md`, `README.md`, `docs/ROADMAP.md`
- **Verified:** Tests assert the file is gone and tile URLs go straight to the USGS service. Scan, map tiles and offline tile maths still pass (647 tests) and a full browser scan ran. Not verified: that the deployed route now returns 404 (preview is behind deployment protection).

### KL-012 · Deployment headers (P2)

- **Problem:** No Content-Security-Policy or other security headers. Any injection has unrestricted script and network access to the session token and find locations.
- **Change:** Headers on every response: Content-Security-Policy, X-Content-Type-Options nosniff, Referrer-Policy no-referrer, X-Frame-Options DENY, Permissions-Policy.
- **Why this way:** script-src is limited to the app's own files (plus WebAssembly for the 3D reader), which is what stops an injected script. connect-src and img-src allow any https host on purpose: lidar tile addresses come back from USGS and NRCan at run time from hosts that change, and a tight list would break scans. Inline styles stay allowed because the app and MapLibre set style attributes.
- **Files:** `vercel.json`, `tests/deploy/headers.test.ts`
- **Verified:** Chromium with the exact headers applied to every response: boot, fonts, map, search, a full scan with candidate detail, sky view, water and topo layers, and a site page with photos produced 0 policy violations; an injected inline script and an injected event handler were both blocked. Not verified: the headers on the live deployment, 3D (WebAssembly) and Supabase calls under the policy, and iOS Safari. Check the preview before merging.

### KL-011 · Migrations (P2)

- **Problem:** Re-running the older migrations restores the old next_find_seq (number reuse) and functions without search_path, silently undoing the 20261212 fix. This breaks hard rule 6.
- **Change:** The older files now define the touch functions exactly as 20261212 does, and create next_find_seq only when it is missing.
- **Why this way:** Editing the older files is the only way to make them safe to re-run; no database change is needed because the live functions are already the fixed versions.
- **Files:** `supabase/migrations/20261211_notebook.sql`, `supabase/migrations/20261211_known_sites.sql`, `tests/supabase/migrations.test.ts`
- **Verified:** On a throwaway local PostgreSQL 16 with stubbed auth and storage: with the original file, a re-run reset the next find number from 3 to 1 and dropped search_path (defect reproduced). With the fixed files, function definitions were byte-identical after two rounds of re-runs and the next number was 3. Not applied to the live database (not needed). 20261213_hunts.sql could not run on the stub (needs Supabase's extensions schema); it is unchanged.

### KL-033 · Known-site links (P3)

- **Problem:** Imported source_url values go into href without checking the scheme, so a research CSV containing javascript: becomes a tappable link.
- **Change:** Source links are kept only when they start with http:// or https://, at import and again when the sheet draws them.
- **Why this way:** Checking in both places covers sites imported before this fix.
- **Files:** `src/data/importSites.ts`, `src/ui/siteSheet.ts`, `tests/data/importSites.test.ts`, `tests/ui/sites.test.ts`
- **Verified:** Two tests failed first, then passed: javascript: and data: links are dropped at import and are not rendered for an existing site.

## Phase 2: functional reliability (2026-12-12)

| Check | Baseline | After Phase 1 | After Phase 2 |
| --- | --- | --- | --- |
| Open P1 | 2 | 0 | 0 |
| Open P2 | 18 | 16 | 9 |
| Open P3 | 25 | 24 | 19 |
| Issues resolved | 0 | 5 | 17 of 50 |
| Unit tests | 648 passing | 647 passing | 699 passing (52 added) |
| Build and type check | clean | clean | clean |
| Start-up with phone storage blocked | page error, legal notice never shown | same | starts normally, 0 page errors |
| Hunt tile that keeps stopping its worker (local PostgreSQL) | retried without limit (7 tries and counting) | same | failed after 3 tries |
| Malformed or oversize hunts accepted by the database (of 6 tried) | 6 | 6 | 0 |

Browser regression on the production build at 390 x 844: a scan on the 96 W line near Tulsa returned 3 candidates in 22 s; a scan near Spiro returned 4 candidates in 26 s on one run and failed on later runs with "Elevation service not responding. Try again." Those failures were the USGS lookup service: called directly it took 23.6 s to answer once and returned a 504 after 29.7 s the next time. No console errors from the app in either case.

Not checked in this phase: iOS Safari, a real signed-in session, the live database, and anything that needs a request to stall or fail inside the scan worker (covered by tests with stubs only).

### KL-003 · Scan worker client (P2)

- **Problem:** Two scans can share one worker with no request id, so the second scan can receive the first scan's results, and the first never settles.
- **Root cause:** No scan id and no single-flight guard.
- **Change:** Every scan carries an id. The client ignores answers for any other id, starting a scan ends the one before it, and the worker drops a replaced scan after its download. A scan ended this way closes its panel quietly.
- **Why this way:** A worker runs one scan at a time, so the newer scan wins. Queueing would have needed a scheduler; ending the older scan is the smallest change that makes both settle.
- **Files:** `src/scan/client.ts`, `src/scan/worker.ts`, `src/ui/scanPanel.ts`, `tests/scan/startScan.test.ts`, `tests/scan/worker.test.ts`, `tests/ui/scanPanel.test.ts`, `tests/scan/detail.test.ts`, `tests/scan/requestRender.test.ts`
- **Verified:** 8 new tests failed first, then passed: two overlapping scans settle independently, a late answer or progress from the older scan never reaches the newer one, and the worker (run with its network stubbed) neither scans nor reports for a replaced scan. Browser: repeat taps during a real scan still give one result. Not verified in a real browser: two scans truly overlapping (needs the Scan accuracy run and a map scan at once).

### KL-005 · Elevation and point-cloud fetches (P2)

- **Problem:** Elevation and lidar requests have no timeout. A stalled request leaves the scan at "FETCHING 0%", a computed view on "Computing...", and the 3D page on "Reading points" until the user cancels.
- **Root cause:** Only the NHD and wells lookups use AbortSignal.timeout.
- **Change:** Time limits: 45 s for the tile lookup, 90 s for reading a 1 m window, 45 s for each point-cloud file. Each reports the service as not responding.
- **Why this way:** The lookup limit sits above the 30 s at which the USGS gateway itself gives up (measured during testing: one answer took 24 s, the next was a 504 at 30 s), so it only ends requests the service has already abandoned.
- **Files:** `src/elevation/deadline.ts`, `src/scan/worker.ts`, `src/pointcloud/worker.ts`, `src/pointcloud/read.ts`, `tests/elevation/deadline.test.ts`, `tests/scan/worker.test.ts`, `tests/pointcloud/read.test.ts`
- **Verified:** Tests with a request that never answers and fake timers: the lookup, the window read and the worker scan all end with an error instead of waiting. Not verified in a real browser: a stalled request (worker requests could not be intercepted). Observed live: with the USGS index failing, the scan ended with "Elevation service not responding. Try again." after 26 s.

### KL-006 · Elevation reader (P2)

- **Problem:** One unreadable tile fails the whole scan window (and one failed .laz aborts the 3D load); nothing is retried.
- **Root cause:** Errors are not isolated per tile.
- **Change:** A tile or point-cloud file that cannot be opened or read is tried once more, then skipped. The window read fails only when skipped tiles leave under 20% of the window, and then as a read failure, not as "no lidar here".
- **Why this way:** Older surveys usually cover the same ground, so skipping one bad file normally costs nothing. The 20% floor is the existing coverage rule, reused so a failed download is never mistaken for an area without lidar.
- **Files:** `src/elevation/read.ts`, `src/pointcloud/read.ts`, `tests/elevation/elevation.test.ts`, `tests/pointcloud/read.test.ts`
- **Verified:** 7 new tests failed first, then passed (one bad tile of three, a tile that fails once, unreadable pixels, all tiles failing, a sliver left; the same for point-cloud files). Real scans still return candidates. Not verified in a real browser: an actual failing tile.

### KL-008 · Offline areas, start-up (P2)

- **Problem:** Unguarded localStorage and Cache access. If storage is blocked the offline sheet throws at mount and everything mounted after it (router, finds layer, first-launch, boot) never starts. saveArea throws on quota, leaving Save disabled and the downloaded cache orphaned.
- **Root cause:** Other modules use a guarded local() helper; these do not.
- **Change:** Storage is read through a guard with an in-memory fallback. Saving an area checks that its list entry was really written; if not, the downloaded tiles are removed and the save reports that the phone refused the space.
- **Why this way:** An area that is not listed could never be found or deleted again, so keeping its tiles would leak space.
- **Files:** `src/state/storage.ts`, `src/offline/areas.ts`, `src/offline/offlineSheet.ts`, `src/ui/rail.ts`, `src/field/fieldSheet.ts`, `src/pointcloud/page.ts`, `tests/offline/blockedStorage.test.ts`
- **Verified:** 5 tests failed first, then passed. Browser with storage blocked: on the baseline build the app threw at start-up, the first-launch legal notice never appeared and Offline areas would not open (screenshots/KL-008-before-storage-blocked-390.jpg); on the fixed build the notice shows, the app starts, My location shows its notice and Offline areas opens, with no page errors (screenshots/after/KL-008-storage-blocked-390.jpg).

### KL-004 · Hunts page (P2)

- **Problem:** Opening the app directly at #/hunts leaves the list on "Loading..." forever.
- **Root cause:** Refresh only runs on the closed-to-open transition.
- **Change:** The list also loads when an account is present and no list has been fetched yet.
- **Why this way:** One condition; no change to when an already loaded list refreshes.
- **Files:** `src/hunt/huntsPage.ts`, `tests/hunt/page.test.ts`
- **Verified:** Test failed first (list stayed on Loading), then passed. Not verified in a real browser (needs a signed-in cold start at #/hunts).

### KL-009 · Known-site sheet (P2)

- **Problem:** Saving a new known site twice quickly creates two sites, and Delete removes a site on a single tap with no confirmation.
- **Root cause:** No in-flight flag; no confirm step.
- **Change:** Save and Delete are disabled while a request is in flight, and Delete takes a second tap ("Tap again to delete"), the same pattern as the Hunts page.
- **Why this way:** Reuses the confirmation pattern already in the app instead of adding a dialog.
- **Files:** `src/ui/siteSheet.ts`, `tests/ui/sites.test.ts`
- **Verified:** 3 tests: a double tap on Save adds one site (failed first), one tap on Delete deletes nothing (failed first), and a failed save can be retried.

### KL-023 · Scan results (P3)

- **Problem:** A scan that finds nothing keeps the previous area's candidates in the dock, and the collapsed bar can keep a stale "Top" line when a new scan has the same count.
- **Root cause:** Store is not cleared on empty results; render key uses count and positional ids.
- **Change:** An empty scan result clears the candidate list and collapses the dock; the dock redraws whenever the candidate list itself changes.
- **Why this way:** Comparing the list reference is cheaper and more certain than widening the text key.
- **Files:** `src/ui/scanPanel.ts`, `src/ui/dock.ts`, `tests/ui/scanPanel.test.ts`, `tests/ui/dock.test.ts`
- **Verified:** 2 tests failed first, then passed.

### KL-024 · Finds and dismissal (P3)

- **Problem:** Dismissing a candidate that is also a saved find makes the find show "Not found in latest scan".
- **Root cause:** Dismissed candidates are filtered before matching.
- **Change:** Scan results are matched against saved finds before dismissed candidates are removed; the dismissed ones are dropped only from what is shown.
- **Why this way:** The filter moved one step later; the matching code is untouched.
- **Files:** `src/notebook/sync.ts`, `src/main.ts`, `tests/notebook/save.test.ts`
- **Verified:** 2 tests failed first, then passed: a dismissed candidate on a saved find marks the find as seen and stays out of the results.

### KL-027 · Find sheet (P3)

- **Problem:** Optimistic edits are not rolled back when the save fails; Snapshot and Delete have no in-flight guard (repeat taps can upload duplicate snapshots); notes save only on blur.
- **Root cause:** No rollback or guard.
- **Change:** A status or confidence change the server refuses is put back (on screen and in the app state). Snapshot and the delete confirmation take one request at a time. Notes are also saved when the sheet closes.
- **Why this way:** Typed notes are kept in the field after a failed save so nothing typed is lost; only the saved marker goes back, so the next attempt retries.
- **Files:** `src/notebook/findSheet.ts`, `src/notebook/snapshot.ts`, `tests/notebook/ui.test.ts`, `tests/notebook/m0.test.ts`
- **Verified:** 5 tests failed first, then passed.

### KL-029 · Error wording (P3)

- **Problem:** HTTP errors are reported as "offline". In the local preview the 3D page said "Offline. The point cloud needs a connection." when /api/pointclouds returned 404; a 429 or 500 from USGS tells the user they are offline.
- **Root cause:** Any non-OK response maps to offline.
- **Change:** New "unavailable" code for an error status, an unreadable answer or a timeout. Only a request that never got through is "offline". The scan panel and Layers sheet have their own wording for it.
- **Why this way:** Telling Colin he is offline when USGS is down sends him to check the wrong thing.
- **Files:** `src/elevation/errors.ts`, `src/elevation/tiles.ts`, `src/elevation/coverage.ts`, `src/pointcloud/client.ts`, `src/scan/worker.ts`, `src/ui/scanPanel.ts`, `src/ui/layersSheet.ts`, `tests/elevation/elevation.test.ts`, `tests/pointcloud/client.test.ts`, `tests/ui/scanPanel.test.ts`
- **Verified:** Tests for 429, 503, an HTML answer and a network failure on the lookup, the coverage index and the point-cloud function. Limit: when the service fails without cross-origin headers (the live 504 seen in testing), the browser reports it as a failed request, so it still reads as not responding; the wording for that case does not say "offline".

### KL-034 · Hunt worker SQL (P3)

- **Problem:** A tile that crashes the worker is re-queued forever (the 3-try limit lives only in hunt_submit); hunt size is enforced only on the client.
- **Root cause:** Reclaim path ignores attempts; hunt_create trusts its input.
- **Change:** hunt_claim fails a tile for good after 3 tries when its worker keeps dying, and counts it on the hunt. hunt_create refuses more than 2000 tiles and any tile whose box is not a small, real lng/lat box.
- **Why this way:** Edited in place because the file is create-or-replace and must stay safe to re-run (rule 6, and the lesson of KL-011).
- **Files:** `supabase/migrations/20261213_hunts.sql`, `tests/supabase/migrations.test.ts`, `tests/hunt/tiles.test.ts`
- **Verified:** On a throwaway local PostgreSQL 16: with the original file a dying tile reached 7 attempts and was still running, and a 2001-tile hunt and five malformed tiles were all accepted (defect reproduced). With the fixed file the tile failed at 3 tries, the hunt closed as done with 2 failed, and all six bad hunts were refused; the file ran twice without error. A test confirms the largest hunt the app allows fits the server limits from latitude 25 to 60. NOT APPLIED to the live database: Colin needs to re-run the file in the SQL editor. Sign-ups being disabled in Supabase Auth is still unconfirmed.

### KL-007 · Elevation reader, UTM zones (P2)

- **Problem:** Tiles in a neighbouring UTM zone are skipped, which can give a false "No 1 m lidar here yet" near a zone boundary (96 W runs through the Tulsa/Osage area).
- **Root cause:** Zone is chosen from the view centre and other-zone tiles are dropped.
- **Change:** Tiles published in a neighbouring UTM zone are resampled into the window with the code that already handles the Canadian grid, instead of being skipped.
- **Why this way:** Reuses tested code. Writing the test also exposed that resampling placed cells in the last partial lattice step up to a few metres off when the window size was not a multiple of 16 (Canadian tiles too); the lattice now keeps even spacing.
- **Files:** `src/elevation/read.ts`, `tests/elevation/elevation.test.ts`
- **Verified:** Test failed first (0 cells filled), then passed with every cell filled and positions within 0.1 m. Browser: a scan on the 96 W line north of Tulsa returned 3 candidates (screenshots/after/phase2-scan-96w-390.jpg). Not verified: a place where the only coverage is in the other zone (none identified).

### Found while fixing

- The USGS tile lookup can take 24 s and fails with a 504 at about 30 s. One automatic retry of the lookup would turn many "not responding" messages into a slower success. Not done: it is a behaviour change outside the approved list. Suggested as a new P3.
- Resampled tiles (Canada, and now neighbouring UTM zones) were placed a few metres off in the last partial lattice step of windows whose size is not a multiple of 16. Fixed with KL-007.

## Phase 3: workflow and wording (2026-12-12)

| Check | Baseline | After Phase 2 | After Phase 3 |
| --- | --- | --- | --- |
| Open P2 | 18 | 9 | 9 |
| Open P3 | 25 | 19 | 13 |
| Issues resolved | 0 | 17 | 23 of 50 |
| Unit tests | 648 passing | 699 passing | 712 passing |
| Build and type check | clean | clean | clean |
| History entries after map, Sites, a site, Back, Back (Chromium) | 6 | 6 | 4 |
| Out-of-range coordinates sent to the outside place search | yes | yes | no |

Two Phase 3 items are not done because they are Colin's decisions, not defects: KL-041 (the Maps button: add a notice or remove it) and KL-047 (the Units setting: finish it or remove it).

### KL-021 · Sign-in (P3)

- **Problem:** Pressing Enter (the keyboard Go key) in the password field does not sign in, and repeat taps on Sign in fire parallel requests.
- **Root cause:** Inputs are not in a form; no in-flight guard.
- **Change:** Enter in the email or password field signs in; the Sign in button is disabled while a request is pending.
- **Why this way:** A key handler rather than a form element: it keeps the markup as it is and behaves the same on the phone keyboard.
- **Files:** `src/ui/settings.ts`, `tests/ui/sites.test.ts`
- **Verified:** 2 tests failed first, then passed. Not verified with a real account or on the iPhone keyboard.

### KL-022 · Search (P3)

- **Problem:** Out-of-range coordinates such as "999,999" give no feedback at all.
- **Root cause:** No message for a parsed-but-invalid input.
- **Change:** A coordinate pair that is not a usable position shows "Those coordinates are outside North America. Use latitude, longitude, such as 35.31, -94.57." and is not sent to the place search.
- **Why this way:** The test showed these inputs were being passed to the outside place search as if they were place names; stopping that is also the more private behaviour.
- **Files:** `src/geo/coords.ts`, `src/ui/searchBar.ts`, `tests/ui/placeSearch.test.ts`
- **Verified:** 5 tests (999,999; 120, 500; a longitude without its minus sign; 0 0) failed first, then passed; a ZIP code and ZIP+4 still go to the place search.

### KL-040 · First-launch and Laws copy (P3)

- **Problem:** The copy says "nothing leaves this phone unless you export it yourself", but saved finds, notes and snapshots are stored in Supabase, and scans send the scanned box to USGS and other public services.
- **Root cause:** Copy predates the notebook.
- **Change:** "Keep locations private. KLIDAR never shares them: saved finds stay in your private account, scans only read public elevation data, and nothing goes to anyone else unless you export it yourself."
- **Why this way:** The old line said nothing leaves the phone, which is not true of saved finds or of scans. Colin should read the new line and change it if he wants different words.
- **Files:** `src/ui/legal.ts`, `tests/ui/legal.test.ts`
- **Verified:** Test failed first, then passed; a second test confirms the three laws, the no-digging rule and the reporting number are unchanged. Browser at 320, 375, 390 and 430 wide: the line is one line longer than before at 390 (4 lines); the first-launch screen already scrolled at 390 x 844 and now scrolls 43 px instead of about 23 px, with the I understand button still showing at the bottom edge (screenshots/after/KL-040-first-launch-390.jpg).

### KL-028 · Router (P3)

- **Problem:** The in-app Back button pushes a new history entry instead of going back, so an iOS swipe-back reopens the page just closed. Sheets and hunt detail are not in history.
- **Root cause:** Back sets page state, which pushes.
- **Change:** When the page being opened is the one the current page was opened from, the router steps back in history instead of adding an entry.
- **Why this way:** Each entry remembers where it was opened from, so only a true return is treated as Back; ordinary navigation still adds entries. Sheets and hunt detail are still not in history (left as is: adding them changes how Back behaves everywhere).
- **Files:** `src/sites/router.ts`, `tests/sites/pages.test.ts`
- **Verified:** Test failed first, then passed. Chromium: map to Sites to a site and back twice left history at 4 entries (it grew to 6 before), and the browser Back afterwards did not reopen the closed page. Not verified: the iOS swipe-back gesture itself.

### KL-026 · Hunts page (P3)

- **Problem:** "Scan now" can run two loops after Stop then Scan now; the delete button stays armed ("Tap again to delete") across repaints.
- **Root cause:** Loop keyed on a shared boolean; no disarm timer.
- **Change:** Each scan loop carries a run number and ends when it is no longer the current one. An armed Delete goes back to Delete after 4 seconds.
- **Why this way:** A run number is the smallest way to end a loop that is waiting on a request.
- **Files:** `src/hunt/huntsPage.ts`, `tests/hunt/page.test.ts`
- **Verified:** 2 tests failed first, then passed.

### KL-025 · Hunt queue (P3)

- **Problem:** Hunt-queue candidates are not matched to saved finds, so Save on an already-saved spot creates a duplicate find.
- **Root cause:** Queue load skips matchScan.
- **Change:** Queue results are matched to saved finds with the same pairing the map scan uses, so a result on a saved spot opens as that find.
- **Why this way:** The pairing was split out of matchScan and reused; nothing about map-scan matching changed (its tests pass untouched).
- **Files:** `src/hunt/huntsPage.ts`, `src/notebook/match.ts`, `tests/hunt/page.test.ts`
- **Verified:** Test failed first, then passed.

## Phase 5: accessibility, in progress (2026-12-12)

| Check | Baseline | Now |
| --- | --- | --- |
| Open P2 | 18 | 7 |
| Issues resolved | 0 | 25 of 50 |
| Unit tests | 648 passing | 724 passing |
| Tab stops outside an open sheet (Layers, 1280 x 800) | all | 0 of 41 |
| Tab stops outside an open page (Sites) | not limited | 0 of 30 |
| Tab stops before the search box on the map | 20 (map and 19 markers) | 0 |
| Escape closes a sheet, focus returns to its opener | no | yes |

### KL-013 · All bottom sheets (P2)

- **Problem:** Sheets had no accessible name, did not take focus, let Tab wander through the controls behind, and ignored Escape.
- **Root cause:** `mountSheet` only set `role=dialog`.
- **Change:** Each sheet is named by its heading (aria-labelledby), takes focus when it opens, keeps Tab inside it, closes on Escape (unless a photo lightbox is open on top), and returns focus to the control that opened it.
- **Why this way:** All in the one shared sheet mount, so every sheet gets it and no sheet's own code changed.
- **Files:** `src/ui/sheet.ts`, `tests/ui/sheetDialog.test.ts`
- **Verified:** 8 tests failed first, then passed. Chromium at 1280 x 800 on the production build: the Layers sheet reports the name Layers, 0 of 41 Tab stops landed outside the sheet (baseline: every stop was outside), Escape closed it and focus returned to the Layers button. Not verified with VoiceOver on the iPhone.

### KL-014 · Keyboard order on the map (P2)

- **Problem:** The first 20 Tab stops were the map and its 19 site markers, and an open page left everything behind it reachable.
- **Root cause:** `#map` came before `#ui` in the document, and nothing made covered content inert.
- **Change:** The controls layer now comes before the map in the document, with explicit z-index so the picture is unchanged (map 0, controls 1). While a page or sheet is open, the map and the map controls are set inert.
- **Why this way:** Document order is what sets Tab order; changing it is smaller and safer than giving controls tabindex numbers. inert is the platform way to take covered content out of keyboard and screen-reader reach.
- **Files:** `index.html`, `src/styles/base.css`, `src/ui/inert.ts`, `src/main.ts`, `tests/ui/inert.test.ts`, `tests/ui/stacking.test.ts`
- **Verified:** Tests failed first, then passed. Chromium on the production build: from a fresh load the first 12 Tab stops are Search, Menu, the rail and Scan, then the map and its markers (baseline: map and 19 markers first). Search bar and Scan button are still on top of the map at 390 x 844; wheel zoom still reaches the map; all 19 markers were clickable when in view and a click opened the site. With the Sites page open, 0 of 30 Tab stops were outside the page. A first run of this check appeared to fail; it was a stale page load, and the repeat from a fresh load passed. Screenshot after/KL-014-home-390.jpg. Not verified in iOS Safari.

### KL-015 · Buttons, inputs (P2)

- **Problem:** Most controls had no keyboard focus ring, no pressed state and no disabled look; the chamfer clipped the browser ring and the search input removed it.
- **Root cause:** No :focus-visible, :active or :disabled rules.
- **Change:** One shared focus ring drawn 2 px inside the control (dark on accent fills), the search box border turns accent while the input has focus, buttons dim to 70% while pressed and to 40% when disabled.
- **Why this way:** An inset outline survives clip-path, needs no extra markup, and uses only theme colours.
- **Files:** `src/styles/base.css`, `tests/ui/states.test.ts`
- **Verified:** Tests failed first, then passed. Chromium at 1280 x 800: focused chip reports a 2 px solid outline at -2 px; the search box border reads #D9E8FF with focus; screenshots after/KL-015-focus-in-sheet-1280.jpg and after/KL-015-focus-search-1280.jpg. Pressed and disabled looks are covered by the rule test only; not checked on a touch screen.

### KL-016 · Map markers (P2)

- **Problem:** Map markers were 24 to 36 px, under the 44 px tap size.
- **Root cause:** The button is the drawn size.
- **Change:** Each marker button gets a transparent 44 px tap area centred on the mark. The drawn size is unchanged.
- **Why this way:** A pseudo-element keeps MapLibre marker anchoring and the look exactly as they were.
- **Files:** `src/styles/base.css`, `tests/ui/states.test.ts`
- **Verified:** Tests failed first, then passed. Chromium: all 19 public markers respond 20 px off-centre (baseline: 12 px was the limit of a 24 px mark) and still measure 24 px drawn. Candidate, find and known-site marks share the same rule but were not exercised in the browser (no candidates or account available).

### KL-017 · Candidate card in the dock (P2)

- **Problem:** The expanded candidate card ran off the right edge; score, evidence line and 3D button were clipped.
- **Root cause:** A flex item will not shrink below its content width by default, and the one-line evidence text set that width (412 px in a 366 px track).
- **Change:** min-width: 0 on the card, so the evidence line truncates with its ellipsis as intended.
- **Why this way:** One declaration; the card design is untouched.
- **Files:** `src/styles/base.css`, `tests/ui/states.test.ts`
- **Verified:** Test failed first, then passed. The live elevation service was refusing requests, so this was measured in Chromium on the real dock markup with the baseline stylesheet and the new one: card width 412 px at 320, 390 and 430 wide before; 250, 320 and 360 px after, with the score and both buttons inside the card (screenshots KL-017-before-card-harness-390.jpg, after/KL-017-card-harness-390.jpg). Not yet re-checked after a live scan.

### KL-019 · Rail in landscape (P2)

- **Problem:** Sideways on a phone, Sites and 3D view were below the screen; the layout model still assumed three rail buttons.
- **Root cause:** Six buttons in one fixed column need 454 px.
- **Change:** At 700 px high or less the rail takes two columns, and at 480 px or less three. The status message moves left to clear the wider rail. The layout model now has six buttons and the same break points.
- **Why this way:** Keeps every button 44 px and in the same order; on the target phone in portrait nothing changes.
- **Files:** `src/styles/base.css`, `tests/ui/states.test.ts`, `src/ui/layout.ts`
- **Verified:** Tests failed first, then passed. Chromium: 844 x 390 all six on screen, lowest edge 246 px (baseline: two buttons off screen); 375 x 667 and 320 x 568 two columns, lowest edge 298 px; 390 x 844 unchanged, one column. Screenshots after/KL-019-rail-landscape-844x390.jpg, after/KL-019-rail-375x667.jpg. Known limit: at 320 x 568 with a candidate card open, the Scan view button and the Profile button overlap by about 23 px. Not checked on a real iPhone with its side safe areas.

### KL-020 · Sheets on tablet and desktop (P2)

- **Problem:** Sheets were as wide as the window (2,560 px at 2560 x 1440).
- **Root cause:** left: 0; right: 0 at every size.
- **Change:** From 768 px wide the sheet is 520 px and centred.
- **Why this way:** Phone layout is untouched; no transform, so the slide-up animation is unchanged.
- **Files:** `src/styles/base.css`, `tests/ui/states.test.ts`
- **Verified:** Test failed first, then passed. Chromium: 520 px wide and centred at 768 x 1024, 1280 x 800 and 2560 x 1440 (screenshot after/KL-020-settings-1280x800.jpg).

### KL-036 · Scan view button (P3)

- **Problem:** In Scan view, Save and 3D the icon sat about 4 px above the label with no gap.
- **Root cause:** Icon and text were inline, on the text baseline.
- **Change:** Those buttons are now inline-flex, centred, with an 8 px gap.
- **Why this way:** Same rule the other icon buttons already use.
- **Files:** `src/styles/base.css`, `tests/ui/visualDefects.test.ts`
- **Verified:** Test failed first, then passed. Chromium at 390 x 844: icon centre 728.0 px, label centre 727.8 px, gap 8.0 px (screenshot after/KL-036-037-home-390.jpg). The second half of the finding (Scan view floating above an open card) is a layout choice and is left as it is.

### KL-037 · Map attribution (P3)

- **Problem:** The map credit was a rounded pill in Helvetica, the only rounded element in the app.
- **Root cause:** MapLibre's own rule for the compact control out-ranked the app rule.
- **Change:** A more specific rule: no radius, Geist Mono small caps like the other chips.
- **Why this way:** Restyle only. It stays where it is; moving it to the bottom edge would collide with the dock and is a layout decision.
- **Files:** `src/styles/base.css`, `tests/ui/visualDefects.test.ts`
- **Verified:** Test failed first, then passed. Chromium: border radius 0 px, Geist Mono 10 px (baseline 12 px radius, Helvetica). Screenshot after/KL-036-037-home-390.jpg.

### KL-038 · Sheets over the rail (P3)

- **Problem:** Sheets were 90% opaque, so rail buttons and the coordinate chip showed through the sheet.
- **Root cause:** Sheets used the translucent panel colour meant for small chips over the map.
- **Change:** The sheet paints the panel colour over the scheme background, which is opaque in every colour scheme. Chips over the map keep 90%.
- **Why this way:** No new colour values; follows whichever scheme is active.
- **Files:** `src/styles/base.css`, `tests/ui/visualDefects.test.ts`
- **Verified:** Test failed first, then passed. Chromium: sheet background colour rgb(11, 15, 20) under the panel tint (screenshot after/KL-038-layers-opaque-390.jpg). Only the Gunmetal scheme was looked at.

### KL-042 · Small visual defects (P3)

- **Problem:** Six small defects: blue native search clear button, a truncated filter, no gap in the field notice, toasts running off screen, a doubled line in the terrain-view control, broken corners on law cards.
- **Root cause:** Missing or overridden rules; law cards used a clipped inset line that cannot draw a cut corner.
- **Change:** Clear button drawn in the theme colour; site filters stack below 408 px of width; 10 px gap before the first rule; toasts wrap within the screen less 16 px each side; the two terrain rows overlap by 1 px; law cards use the same drawn frame as panels.
- **Why this way:** Each is the smallest rule that fixes its item; the law cards reuse the existing frame helper instead of a new technique.
- **Files:** `src/styles/base.css`, `tests/ui/visualDefects.test.ts`, `src/ui/legal.ts`
- **Verified:** 10 tests failed first, then passed. Chromium at 390 x 844: three filters 354 px wide with full labels; field notice gap 10 px; a 76-character toast spans 16 to 374 px on two lines; terrain rows overlap 1 px; search placeholder still fits. Screenshots after/KL-042-search-clear-390.jpg, after/KL-042-site-filters-390.jpg, after/KL-042-law-cards-390.jpg. The clear button rule is WebKit-prefixed and was seen in Chromium only, not Safari.

### KL-031 · Computed views (P3)

- **Problem:** Replaced view requests were still fully computed, each render made a new canvas up to 2200 x 2200, and a throw while reading candidate detail left the sheet on "Reading the scan...".
- **Root cause:** The worker handled every render message in turn with no idea a newer one was waiting; paint() created a canvas each time; the detail handler had no try/catch.
- **Change:** The worker notes the newest render request, yields once, and answers "superseded" for any request that has been replaced before computing it. The map layer keeps one canvas and redraws it. A detail read that throws answers with no detail.
- **Why this way:** The map layer already ignores answers to requests it has replaced, so the new answer needs no handling. Nothing in the render or detail maths changed.
- **Files:** `src/scan/worker.ts`, `src/map/computedLayer.ts`, `tests/scan/worker.test.ts`, `tests/map/computedLayer.test.ts`
- **Verified:** 3 tests failed first, then passed (two requests queued together: the first is dropped and the second drawn; two renders use one canvas; a throwing detail read answers). In Chromium, four view taps in a row ended on Sky view with no console errors, but the USGS elevation service was returning 504 at the time, so the computed picture itself could not be confirmed in the browser.

### KL-032 · Store subscribers (P3)

- **Problem:** Every state change, including each compass tick, serialised all finds and rebuilt two map outlines; dragging the topo year slider re-added the map source on every step.
- **Root cause:** Subscribers compared serialised copies of their data without first checking whether their part of the state had changed.
- **Change:** The notebook does nothing while another page is showing and only re-serialises when handed a different list. The hunt outline and profile line return early unless their own state changed. A layer that is already showing gets new tiles 200 ms after the value settles; switching a layer on or off is still immediate.
- **Why this way:** Reference checks cost nothing and keep the existing comparison as the second line of defence.
- **Files:** `src/notebook/notebookPage.ts`, `src/hunt/drawArea.ts`, `src/profile/profileTool.ts`, `src/map/contextLayers.ts`, `tests/notebook/ui.test.ts`, `tests/hunt/draw.test.ts`, `tests/profile/profileTool.test.ts`, `tests/map/contextLayers.test.ts`
- **Verified:** 5 tests failed first, then passed, and were confirmed to fail against the old code. Not measured on the phone; the notebook still rebuilds (and loses its scroll position) when a find really changes.

### KL-048 · Smaller hardening items (P4), partly resolved

- **Problem:** Snapshot bucket had no size or type limit; the CSV formula guard missed a leading tab or return; recently viewed tile addresses stayed cached after sign-out; Google Fonts loads on every start.
- **Change:** Three of the four items. A new migration limits the snapshot bucket to JPEG files of at most 8 MB. The CSV export also neutralises cells that start with a tab or carriage return. Signing out deletes the cache of recently viewed map tiles (saved offline areas are kept).
- **Why this way:** Each is the smallest change for its item. The fourth item, loading Geist from Google Fonts on every start, is not done: self-hosting needs the font files added to the repository or a font package added as a dependency, which is Colin's call.
- **Files:** `supabase/migrations/20261214_snapshot_bucket_limits.sql`, `src/notebook/export.ts`, `src/ui/cache.ts`, `src/ui/settings.ts`, `tests/supabase/migrations.test.ts`, `tests/notebook/export.test.ts`, `tests/ui/sites.test.ts`
- **Verified:** 3 tests failed first, then passed. The migration was run twice on a local PostgreSQL 16 with a stand-in storage.buckets table: both runs succeeded and the bucket read private, 8388608 bytes, {image/jpeg}. It has NOT been applied to the live Supabase project. Sign-out was checked with a stand-in Cache Storage only, not in Safari.

### KL-049 · Smaller accessibility items (P4)

- **Problem:** Buttons carried role=listitem and so lost their button role; search results could not be chosen from the keyboard; the decode effect fed random glyphs to screen readers; some motion ignored the reduced-motion setting; page landmarks were nested; pages ignored the side safe areas.
- **Root cause:** Roles put on the control instead of a wrapper; results listened for mousedown only; the effect wrote noise into the live text; a region role around each page.
- **Change:** Each list row is a list item that contains the button. Search results also answer Enter and Space. While text decodes, the flicker is hidden from assistive technology and the final words are given once. The dock scroll and the direction arrow honour reduced motion. Pages are no longer wrapped in a region, and main carries the page name. Pages pad for the left and right safe areas. Found by the re-run of axe and fixed here: the two map chips are now named by the words on them.
- **Why this way:** A wrapper keeps the list semantics and the button role, and the row looks the same (the button fills its item). One part of the finding was wrong: MapLibre already skips flyTo and easeTo animation when reduced motion is set, so nothing was changed there.
- **Files:** `src/ui/dom.ts`, `src/ui/searchBar.ts`, `src/ui/scramble.ts`, `src/ui/rail.ts`, `src/ui/dock.ts`, `src/hunt/huntsPage.ts`, `src/sites/pages.ts`, `src/notebook/notebookPage.ts`, `src/pointcloud/page.ts`, `src/styles/base.css`, `tests/ui/a11ySmall.test.ts`
- **Verified:** 8 tests failed first, then passed. axe-core 4 in Chromium on the production build: home, Sites, a site page, Settings, Layers and the recent list report no serious or critical violations (baseline: aria-dialog-name serious on every sheet, aria-allowed-role on 19 site cards, plus label-content-name-mismatch on two chips). What remains is the moderate "region" notice for the controls floating over the map. Site cards measure the same as their list item at 390 and 1280 wide; a recent spot was chosen with Tab and Enter. Not tested with VoiceOver; the decode change in particular is verified by unit test only.

### KL-010 · Scan worker memory (P2), partly resolved

- **Problem:** A 2048 x 2048 scan peaked at roughly 265 MB in the water mask alone; iOS may kill the tab mid-scan.
- **Root cause:** Eight 34 MB arrays were alive at once.
- **Change:** The water mask now works in three full-size arrays, reused in turn, instead of eight alive at once. The arithmetic and its order are unchanged.
- **Why this way:** This was the largest single peak in a scan and could be cut without touching any result. The rest of the finding (about 130 MB the worker keeps after a scan, and relief computed for every cell) needs changes to the scan maths and is left open.
- **Files:** `src/scan/ponds.ts`, `tests/scan/ponds.test.ts`
- **Verified:** Measured in Node on a 2048 x 2048 grid with ponds and no-data holes: peak process memory 356 MB before, 269 MB after (about 87 MB less), run time 613 ms before, 505 ms after. The mask is identical: same cell count and checksum at 300, 700 and 2048 cells square, and a test now pins the count and checksum taken from the old code. Not measured on an iPhone, which is where the limit matters.

### KL-030 · 3D view (P3), partly resolved

- **Problem:** Line geometry was re-created without being freed, and closing the view missed some of it.
- **Root cause:** `Group.clear()` removes children but does not free their GPU buffers.
- **Change:** The frame and marker lines free their geometry before they are rebuilt and when the view closes; the marker material is freed on close.
- **Why this way:** This is the leak that grows with use (a rebuild on every frame while the layers spread). The other parts of the finding are left open: the load cannot be cancelled, a start-up failure is swallowed, and the point cap can be exceeded.
- **Files:** `src/pointcloud/framing.ts`, `src/pointcloud/scene.ts`, `tests/pointcloud/framing.test.ts`
- **Verified:** Test failed first, then passed (it checks that emptying a group frees every child's geometry). Not verified in a browser: the 3D view needs the /api/pointclouds function, which the local preview does not serve, so neither the old nor the new build can load points here. GPU memory was not measured.

## Phase 6: after merging main (2026-12-12)

Main gained the long-press menu and the computed-view status line (PR #27) while this work was under way. It was merged in; two files conflicted (`src/scan/worker.ts`, `tests/map/computedLayer.test.ts`) because both sides dropped replaced render requests. Both behaviours were kept. The long-press menu was then checked against the audit fixes at 390, 320 and 1280 wide: it opens, is a labelled dialog, no control is covered, no sideways scroll, axe reports only the two page-level region notices.

### KL-051 · Map status line (P3)

- **Problem:** The map status line was drawn over the map credit (found after merging main).
- **Root cause:** Both started at safe-top + 190 px; main now shows the status line during every computed view.
- **Change:** Status line starts at safe-top + 232 px. On screens 480 px tall or less it sits beside the chips (safe-top + 98 px, right-aligned) because the Scan button is directly under the credit there.
- **Why this way:** A position change only; no new element and the credit keeps its place.
- **Files:** `src/styles/base.css`, `tests/ui/visualDefects.test.ts`
- **Verified:** New test failed before the change and passes after. Browser, merged build: status line overlaps nothing at 390 x 844, 320 x 568, 844 x 390 and 1280 x 800 (before: over the credit at 390; first attempt touched the Scan button at 844 x 390, fixed). Screenshots: after/KL-051-*.jpg.

### KL-052 · Map status line (P3)

- **Problem:** The map said 'Offline' when the lidar service was down and the phone was online (found after merging main).
- **Root cause:** The elevation code 'offline' also means a service that cannot be reached; the new status copy took it literally.
- **Change:** The line now reads 'Elevation service not responding, so this view cannot be computed.' Retry is unchanged.
- **Why this way:** Same words the scan panel already uses for this code; one string.
- **Files:** `src/ui/status.ts`, `tests/ui/status.test.ts`
- **Verified:** New test failed before and passes after; 789 tests pass. Not seen in the browser after the change: it needs the service to be down at that moment.

## Phase 6: from the fresh audit (2026-12-12)

An independent pass that had not seen this folder or the git history tested the build and read the code. Its findings were checked one by one. Six were fixed here; thirteen are logged as open (KL-059 to KL-071).

### KL-053 · Hunt worker (P1)

- **Problem:** Every call to /api/hunt-work failed; background hunts never ran.
- **Root cause:** Only a default export, so Vercel passed a Node request and req.headers.get did not exist.
- **Change:** Export GET and POST.
- **Why this way:** Same pattern as the two working functions; two lines.
- **Files:** `api/hunt-work.ts`, `tests/api/huntWork.test.ts`
- **Verified:** Cause confirmed in the Vercel production log (TypeError at api/hunt-work.ts:44). New test failed before, passes after. NOT yet confirmed on a deployment: needs one cron run or one hunt on the preview.

### KL-054 · Router (P3)

- **Problem:** Back to map could step back twice.
- **Root cause:** The KL-028 fix called history.back(), which lands later; store updates in between repeated it.
- **Change:** Updates are ignored until the step back lands (popstate, hashchange, or 500 ms).
- **Why this way:** Smallest guard; no change to routes.
- **Files:** `src/sites/router.ts`, `tests/sites/pages.test.ts`
- **Verified:** New test: 3 calls to history.back before, 1 after. Not reproduced in the browser by me (my script hung); the fresh audit reproduced the fault on the old build at 60 updates a second.

### KL-055 · Search (P2)

- **Problem:** Coordinate-shaped text was sent to place-search services; '35 N 94 E' went to China.
- **Root cause:** Only exactly two numbers counted as coordinates; the hemisphere form had no range check.
- **Change:** Any text made of numbers, separators, hemisphere letters and the words lat/lng counts as coordinates and stays local (ZIP+4 excepted). Labelled pairs are read. The hemisphere form is range-checked. A hint says the text could not be read.
- **Why this way:** Keeps the promise in the code that coordinates never reach a geocoder.
- **Files:** `src/geo/coords.ts`, `src/ui/searchBar.ts`, `tests/geo/coords.test.ts`
- **Verified:** Tests failed before, pass after. Browser: '35.31, -94.57, 12' gives the hint and 0 geocoder requests; 'lat 35.31 lng -94.57' flies to 35.3100 N 94.5700 W with 0 requests; '35 N 94 E' is refused.

### KL-056 · First-launch notice (P2)

- **Problem:** Tab walked past the first-launch notice.
- **Root cause:** No focus handling on the notice.
- **Change:** Shared keepTabInside helper; released on acknowledge.
- **Why this way:** Same behaviour sheets already have.
- **Files:** `src/ui/dom.ts`, `src/ui/firstLaunch.ts`, `tests/ui/dialogFocus.test.ts`
- **Verified:** Test failed before, passes after. Browser at 1280 x 800: 8 Tab presses alternate between the phone link and I understand; none leave.

### KL-057 · Image viewer (P2)

- **Problem:** Tab left the image viewer and Escape then stopped working.
- **Root cause:** Key handler only on the viewer element; no focus handling.
- **Change:** keepTabInside plus a document-level key handler, both removed on close.
- **Why this way:** Same helper.
- **Files:** `src/sites/gallery.ts`, `tests/ui/dialogFocus.test.ts`
- **Verified:** Test failed before, passes after. Browser: 8 Tab presses all inside; Escape closes and the site page stays.

### KL-058 · Search results (P2)

- **Problem:** Search matches could not be reached with Tab.
- **Root cause:** The field's blur hid the list.
- **Change:** The list closes when focus leaves both the field and the list; Escape in the list returns to the field.
- **Why this way:** No new roles or structure.
- **Files:** `src/ui/searchBar.ts`, `tests/ui/placeSearch.test.ts`
- **Verified:** Test failed before, passes after. Browser: Springfield, Tab lands on the first match, Enter picks it and the list closes.

## Phase 7: remaining open issues

### KL-061 · Profile tool (P3)

- **Problem:** With the USGS index not answering, the profile sheet showed "Reading 1 m lidar…" with no sign of trouble and, when the read finally failed, a line of text with no way to try again. The failure read "Offline" although the phone was online.
- **Root cause:** The sheet had no slow-service state and no retry, and it mapped the lookup error code `offline` (which the lookup uses for any request that never completes) to "Offline".
- **Change:** After 8 s the wait line reads "Still reading. The elevation service is slow to answer." A failed read says "Elevation service not responding, so this line cannot be read." with a Retry button that reads the same line again. "No 1 m lidar covers this line" gets no Retry because trying again cannot help.
- **Why this way:** Same wording and the same Retry button style as the map status line (KL-052), so the two failures read alike. The existing 45 s lookup limit is kept: USGS has been measured answering in 24 to 43 s.
- **Files:** `src/profile/profileTool.ts`, `tests/profile/profileTool.test.ts`
- **Verified:** Two new unit tests, seen failing first; 807 tests pass, tsc and build clean. Browser at 390 x 844: slow note shown at 10 s on a real slow read that then finished in 43 s; with the browser offline the failure message and a 72 x 44 Retry button appear, no horizontal scroll; back online, Retry drew the profile. Screenshots `audit/screenshots/after/KL-061-slow-390.jpg`, `KL-061-failed-390.jpg`.

### KL-062 · Find sheet, notebook list, dock card (P3)

- **Problem:** The find sheet and the notebook list did not say a find is a possibility, not a confirmed site, which rule 2 asks of every candidate and find screen.
- **Root cause:** The line was written for the candidate sheet, the profile and the export, but not carried to the two notebook screens.
- **Change:** One hint line on each: "A possibility, not a confirmed site." under the find number, and "Finds are possibilities, not confirmed sites." above the notebook list. The dock card is left as it is: its title already reads "Possible mound" for every candidate.
- **Why this way:** One short line in the existing hint style; no layout change.
- **Files:** `src/notebook/findSheet.ts`, `src/notebook/notebookPage.ts`, `tests/notebook/ui.test.ts`
- **Verified:** New unit test, seen failing without the change; 808 tests pass, tsc clean. Not seen in a browser: both screens need a signed-in session, which the audit does not have.

### KL-072 · Elevation lookup (scan, computed view, profile) (P2)

- **Problem:** Scans, computed views and profiles failed outright whenever the USGS index ran past its own 30 s gateway limit. This is what made the live scan check fail four times in a row.
- **Root cause:** The lookup asked once. The gateway error carries no CORS header, so the browser reports a failed request, which the app mapped straight to "not responding".
- **Change:** The lookup asks a second time when the request dies or answers 502, 503 or 504. A request ended by the app's own 45 s limit is not asked again, and other answers (429, 404, unreadable) still fail at once.
- **Why this way:** One retry is the smallest change that turns the common failure into a wait. Measured in the page: the same address answered in 26.8 s, failed at 29.3 s, then answered in 9.6 s.
- **Files:** `src/elevation/tiles.ts`, `tests/elevation/elevation.test.ts`
- **Verified:** New unit test, seen failing first. Live in the browser on the final build at 390 x 844: one lookup failed (logged), the scan near Spiro still finished in 24 s with 1 candidate (C-01, score 65), and the Sky view computed view drew with no error.

### KL-065 · Local data (P3)

- **Problem:** Recent search spots stayed on the phone after sign-out and after Clear cache, and Settings did not say what Clear cache keeps.
- **Root cause:** Recents live in localStorage, which neither action touched.
- **Change:** Sign out and Clear cache both forget the recent search spots. The Cache row now reads "Map tiles, the last scan and recent searches. Offline areas are kept." The Clear cache button stays on one line with a gap from the text.
- **Why this way:** Recents are places Colin looked for, so they follow the same rule as recently viewed tiles (KL-048). Offline areas are still removed one by one, as designed.
- **Files:** `src/ui/recent.ts`, `src/ui/settings.ts`, `src/styles/base.css`, `tests/ui/sites.test.ts`
- **Verified:** Two unit tests, seen failing first. Settings row checked in the browser at 320 and 390 wide: text and button do not touch, button 111 x 44, no horizontal scroll. Screenshots `audit/screenshots/after/KL-065-settings-*.jpg`.

### KL-067 · Sign-in errors (P3)

- **Problem:** Every sign-in failure that was not a network failure read "Email or password is not right", including rate limits and an unconfirmed email.
- **Root cause:** One fallback message for every server error.
- **Change:** A small mapping: wrong credentials, too many tries, email not confirmed, and "Could not sign in. Try again." for anything else. The server's own text is never shown.
- **Why this way:** Matches on the wording Supabase returns, with a neutral fallback so an unknown error is not blamed on the password.
- **Files:** `src/ui/settings.ts`, `tests/ui/sites.test.ts`
- **Verified:** Four unit cases, three seen failing first. Not tried against the real backend (no test account).

### KL-068 · First-launch notice (P3)

- **Problem:** On phones the "I understand" button started below the fold with nothing to show the notice scrolls.
- **Root cause:** The button sat at the end of the scrolling text.
- **Change:** The button sits in a solid footer pinned to the bottom of the notice; the law cards scroll under it, cut off mid-card, which shows there is more.
- **Why this way:** Pinning keeps every word of the notice; tightening would have meant cutting legal text.
- **Files:** `src/ui/firstLaunch.ts`, `src/styles/base.css`, `tests/ui/visualDefects.test.ts`
- **Verified:** Unit test on the rule, seen failing first; the focus-trap tests still pass. Browser: button fully in view on load at 320 x 568 (500 to 544), 375 x 667 (599 to 643) and 390 x 844 (776 to 820); no horizontal scroll. Screenshots `audit/screenshots/after/KL-068-first-launch-*.jpg`.

### KL-070 · Map markers in Tab order (P3)

- **Problem:** Tab stopped on all 19 public-site markers, most of them off screen.
- **Root cause:** Every marker is a button, and off-screen markers stay in the page.
- **Change:** A shared helper (`src/map/markerReach.ts`) keeps Tab only on markers inside the map view and re-checks after each map move. Used by the public-site, known-site and saved-find layers.
- **Why this way:** The markers stay tappable and labelled; only the keyboard order changes.
- **Files:** `src/map/markerReach.ts`, `src/map/knownLayer.ts`, `src/sites/publicLayer.ts`, `src/notebook/findsLayer.ts`, `tests/map/knownLayer.test.ts`
- **Verified:** Unit test, seen failing first. Browser at 1280 x 800: 19 markers, 0 on screen and 0 tabbable at the start view and near Spiro; zoomed out, 3 on screen and exactly those 3 tabbable.

### KL-069 · Small tap targets (P3), partly resolved

- **Problem:** Under 44 px: map credit toggle 24 x 24, the phone link 118 x 18, 3D colour inputs 26 x 26, small source and licence links on site pages.
- **Change:** The phone link has a 130 x 46 tap area and each colour picker row is at least 44 px tall. Neither looks different.
- **Why this way:** Padding with a matching negative margin, so nothing moves. The map credit toggle is left: its chip is clipped to its chamfer, so a larger tap area means a larger chip, a visual change for Colin to decide. Inline source and licence links are left as text links.
- **Files:** `src/styles/base.css`, `tests/ui/visualDefects.test.ts`
- **Verified:** Unit test on the rules, seen failing first. Phone link measured 130 x 46 in the browser at 320, 375 and 390 wide. Colour pickers not measured in a browser.

### KL-063 · Unknown routes (P3)

- **Problem:** An address the app does not know, such as #/whatever or #/sites/spiro-mounds/extra, showed the map but kept the odd address in the bar.
- **Root cause:** The router fell back to the map page without touching the address.
- **Change:** When the address is not a route, the router replaces it with the plain map address (no new history entry). The bare #/3d address is left alone, as before.
- **Why this way:** The map is home, so an unknown address quietly becomes home; a "not found" screen would be a new screen for a one-person app.
- **Files:** `src/sites/router.ts`, `tests/sites/pages.test.ts`
- **Verified:** Unit test, seen failing first; 821 tests pass. Not re-checked in a browser.

### KL-066 · Hunt worker (P3)

- **Problem:** In the hunt worker, one lane failing sent the answer while the other lane was still scanning; deleting a hunt mid-run answered 502; the cron secret was compared with ===.
- **Root cause:** Promise.all returns at the first rejection; a submit for a tile that no longer exists raises P0002, which was treated like any database error; plain string comparison.
- **Change:** Both lanes always run to their end: a failure stops new tiles from starting, and a tile already being scanned is submitted before the answer goes out. A submit refused with P0002 (tile gone) is skipped and the run carries on. The cron secret is compared without stopping at the first different character.
- **Why this way:** Keeps the handler shape and its status codes; no new dependency.
- **Files:** `api/hunt-work.ts`, `tests/api/huntWork.test.ts`
- **Verified:** Two unit tests, seen failing first; the ten existing worker tests still pass. NOT verified on a deployment: the function only runs on Vercel with the hunts migration applied.

### KL-071 · Small items (P4), partly resolved

- **Problem:** Coordinate recents show the same text twice; Spiro's hero image repeats in the gallery; closing Laws returns to the map, not Settings; Notebook and Hunts pages leave focus on the body; some 9 to 11 px labels.
- **Change:** A recent spot typed as coordinates shows them once. Opening the Notebook or the Hunts page moves focus to its heading, only on arrival.
- **Why this way:** The other three are left: the repeated image is a content choice, Laws returning to Settings needs sheets to stack (a design decision), and the small labels belong to the type-scale work in KL-043.
- **Files:** `src/ui/searchBar.ts`, `src/notebook/notebookPage.ts`, `src/hunt/huntsPage.ts`, `tests/ui/placeSearch.test.ts`, `tests/notebook/ui.test.ts`, `tests/hunt/page.test.ts`
- **Verified:** Three unit tests, seen failing first. Browser: focus lands on the H1 for both pages at all ten audit viewports.

### KL-044 and KL-064, looked at and left open

- **KL-044 (start-up bundle):** a source-mapped build shows maplibre-gl is about three quarters of the start-up script and proj4 most of the rest of the library code; both are needed before the map draws. Lazy-loading the app's own pages would save well under a tenth of the download while changing how every screen is mounted, so it is not done.
- **KL-064 (content security policy hosts):** the download hosts for lidar tiles, point clouds and snapshots come from service answers at run time. A list written from the code alone could break scans in production and cannot be tested from here, because the policy only applies on Vercel. It needs a preview deployment with a signed-in session to collect the real hosts first.

## After release (2026-12-13)

### KL-073 · Server functions called as Node handlers (P1)

- **Problem:** The 3D view did not work in production. `/api/pointclouds` failed on every call (`TypeError: Invalid URL`), as did `/api/hunt-work` (`req.headers.get is not a function`). The 3D failure was there before PR #28; the audit never opened 3D against a deployment and missed it.
- **Root cause:** Each file exported a default function, which Vercel calls as an old-style Node handler, even with `GET` and `POST` also exported.
- **Correction:** KL-053 was marked resolved on a unit test and an assumption. It was not fixed; the production log after that deploy showed the same error.
- **Change:** All three functions export the documented web form, `export default { fetch }`.
- **Files:** `api/pointclouds.ts`, `api/hunt-work.ts`, `api/territories.ts`, `tests/api/huntWork.test.ts`
- **Verified on production (PR #29):** a bad point went from 500 to 400; a lookup at 35.312, -94.569 returned one dataset in 1.2 s; hunt-work without a token answers 401; territories with a bad point answers 400. Not yet seen: the 3D view on the phone and a signed-in hunt run.
- **Also noticed:** the production address answers without Vercel sign-in (home page 200). Rule 1 says the site stays behind deployment protection; on this project that appears to cover preview addresses only. Colin to check in Vercel settings.

## Side effects noticed

- With sheets now visible over pages, the sheet's 90% transparency lets the page behind show through (KL-038, Phase 4). See `screenshots/after/KL-001-find-sheet-from-notebook-390.jpg`.
