# Bug report

50 issues: P1 2, P2 18, P3 25, P4 5. Full fields are in `issues.json`.

**Status on 2026-12-12:** 54 resolved, 18 open (P1 0, P2 4, P3 9, P4 5). Resolved in Phase 1: KL-001, KL-002, KL-011, KL-012, KL-033. Phase 2: KL-003, KL-004, KL-005, KL-006, KL-007, KL-008, KL-009, KL-023, KL-024, KL-027, KL-029, KL-034. Phase 3: KL-021, KL-022, KL-025, KL-026, KL-028, KL-040. Phase 5 so far: KL-013, KL-014. Also resolved since: KL-015, KL-016, KL-017, KL-019, KL-020, KL-036, KL-037, KL-038, KL-042, KL-031, KL-032, KL-049, KL-051, KL-052, KL-053, KL-054, KL-055, KL-056, KL-057, KL-058, KL-061, KL-062, KL-072, KL-065, KL-067, KL-068, KL-070, KL-063, KL-066. What changed and how each was checked is in `FIX-LOG.md`. The entries below are the findings as first written.

Kinds: **confirmed defect** (reproduced or unambiguous in code), **suspected defect** (mechanism read in code, not reproduced), **design recommendation** (judgement, not a bug).

## P0

None found.

## P1

### KL-001 · Notebook page, find sheet, export sheet, toasts (Functional, confirmed defect)

Sheets and toasts open behind full-screen pages. Tapping a find or Export on the Notebook page appears to do nothing.

- **Where:** `src/styles/base.css:51,77-78,185`
- **Steps:** Sign in, open Settings > Notebook, tap a find row (or Export).
- **Expected:** The find sheet (or export sheet) slides up over the notebook.
- **Actual:** The sheet is added to the page but drawn underneath it: elementFromPoint at the sheet centre returns the page; computed z-index is auto for .sheet and 15 for .page. Export has no other entry point.
- **Evidence:** audit/screenshots/33-find-sheet-from-notebook-390.jpg; browser test t6 output "sheetOnTop:false, zSheet:auto, zPage:15"
- **Root cause:** .page has z-index 15; .backdrop and .sheet have none; .toast has 5.
- **Fix:** Give .backdrop/.sheet a z-index above 15 and below first-launch (18); raise .toast above the sheet.
- **Size:** S · **Confidence:** High (reproduced in Chromium with a mocked account)
- **Verify by:** Playwright: open notebook, tap row, assert the sheet contains elementFromPoint at its centre.

### KL-002 · api/proxy.ts (Security, confirmed defect)

The GET proxy can serve attacker-controlled HTML from the app origin. Its allow-list includes the shared path-style S3 host, it passes the upstream content-type through, follows redirects and sets no nosniff or sandbox header.

- **Where:** `api/proxy.ts:10,30-65`
- **Steps:** Host an HTML file in any us-west-2 bucket and open /api/proxy?u=https://s3-us-west-2.amazonaws.com/<bucket>/x.html while signed in.
- **Expected:** Only the intended public lidar data can be fetched, never as an executable document.
- **Actual:** By code reading: the response would be served as text/html on the KLIDAR origin, where script can read the Supabase session and the local copy of find coordinates (klidar.findsCopy).
- **Evidence:** Code review. Not executed (needs a deployed function and an external bucket). The proxy is unused: VIA_PROXY = false in src/map/map.ts:10.
- **Root cause:** Host-only allow-listing of a multi-tenant host; no response hardening.
- **Fix:** Smallest: delete api/proxy.ts and the viaProxy branch in src/map/terrain.ts. If kept: require the /usgs-lidar-public/ path, redirect: manual, force an image/octet content-type allow-list, add nosniff and CSP sandbox.
- **Size:** S · **Confidence:** Medium (code confirmed; S3 path-style reachability not tested)
- **Verify by:** Unit test for the handler rejecting other buckets and HTML types, or confirm the route returns 404 after removal.

## P2

### KL-003 · Scan worker client (Functional, suspected defect)

Two scans can share one worker with no request id, so the second scan can receive the first scan's results, and the first never settles.

- **Where:** `src/scan/client.ts:148-174; src/ui/accuracy.ts:18`
- **Steps:** Start "Rescan labelled finds" in Scan accuracy, close the sheet, tap Scan view.
- **Expected:** Each scan resolves with its own results, or the second is refused.
- **Actual:** By code reading: startScan reuses the busy worker and overwrites onmessage; afterScan may then mark saved finds as missing from the wrong window (a wrong notebook write).
- **Evidence:** Code review by two independent reviewers; not reproduced in the browser (needs labelled finds).
- **Root cause:** No scan id and no single-flight guard.
- **Fix:** Tag scan, step, done and error messages with a scanId and ignore mismatches; reject or queue a second startScan.
- **Size:** M · **Confidence:** Medium
- **Verify by:** Vitest: two overlapping startScan calls with a fake worker resolve independently.

### KL-004 · Hunts page (Functional, suspected defect)

Opening the app directly at #/hunts leaves the list on "Loading..." forever.

- **Where:** `src/hunt/huntsPage.ts:45-53`
- **Steps:** Reload the app at #/hunts while signed in.
- **Expected:** Hunts load once the session is known.
- **Actual:** First render has no account so nothing is fetched; when the account arrives the page is already open so refresh is skipped.
- **Evidence:** Code review; not reproduced (hunts need the real backend).
- **Root cause:** Refresh only runs on the closed-to-open transition.
- **Fix:** Also refresh when hunts === null and an account exists.
- **Size:** S · **Confidence:** Medium
- **Verify by:** Vitest with a fake hunts service: mount at hunts page, then set account, expect list.

### KL-005 · Elevation and point-cloud fetches (Reliability, confirmed defect)

Elevation and lidar requests have no timeout. A stalled request leaves the scan at "FETCHING 0%", a computed view on "Computing...", and the 3D page on "Reading points" until the user cancels.

- **Where:** `src/elevation/tiles.ts:30,46; src/elevation/read.ts:47,66; src/pointcloud/read.ts:24,31`
- **Steps:** Throttle or stall tnmaccess.nationalmap.gov during a scan.
- **Expected:** A clear error after a bounded wait.
- **Actual:** Waits indefinitely.
- **Evidence:** Code review. Browser attempt was inconclusive: Playwright route interception did not reach the worker fetch.
- **Root cause:** Only the NHD and wells lookups use AbortSignal.timeout.
- **Fix:** Pass a timed fetch to findTiles and wrap readWindow in a deadline.
- **Size:** M · **Confidence:** High (code)
- **Verify by:** Vitest with a never-resolving fetch and fake timers.

### KL-006 · Elevation reader (Reliability, confirmed defect)

One unreadable tile fails the whole scan window (and one failed .laz aborts the 3D load); nothing is retried.

- **Where:** `src/elevation/read.ts:45-70; src/pointcloud/read.ts:76`
- **Steps:** Have one of several overlapping tiles return 404/5xx.
- **Expected:** Other tiles still fill the window; one retry.
- **Actual:** Throws read-failed.
- **Evidence:** Code review.
- **Root cause:** Errors are not isolated per tile.
- **Fix:** Skip a failed tile and continue; throw only if nothing was read; one retry with backoff.
- **Size:** M · **Confidence:** High (code)
- **Verify by:** Vitest: three tiles, one rejecting.

### KL-007 · Elevation reader, UTM zones (Functional, suspected defect)

Tiles in a neighbouring UTM zone are skipped, which can give a false "No 1 m lidar here yet" near a zone boundary (96 W runs through the Tulsa/Osage area).

- **Where:** `src/elevation/read.ts:56; src/elevation/window.ts:12`
- **Steps:** Scan a view centred just east of 96 W covered only by a zone-14 project.
- **Expected:** The window is read.
- **Actual:** All NaN, reported as no coverage.
- **Evidence:** Code review; depends on USGS tiling at the boundary, not reproduced.
- **Root cause:** Zone is chosen from the view centre and other-zone tiles are dropped.
- **Fix:** Resample other-zone tiles, or retry the window in the tile's zone.
- **Size:** M · **Confidence:** Medium
- **Verify by:** Unit test with a synthetic other-zone tile; manual scan at 36.2, -95.99.

### KL-008 · Offline areas, start-up (Reliability, confirmed defect)

Unguarded localStorage and Cache access. If storage is blocked the offline sheet throws at mount and everything mounted after it (router, finds layer, first-launch, boot) never starts. saveArea throws on quota, leaving Save disabled and the downloaded cache orphaned.

- **Where:** `src/offline/offlineSheet.ts:28; src/offline/areas.ts:35-90; src/ui/rail.ts:45; src/field/fieldSheet.ts:12`
- **Steps:** Run with storage blocked (Safari private mode with restrictions) or fill the quota while saving an area.
- **Expected:** App starts; a failed save reports an error and cleans up.
- **Actual:** Start-up aborts part-way; or Save stays disabled.
- **Evidence:** Code review.
- **Root cause:** Other modules use a guarded local() helper; these do not.
- **Fix:** Reuse the guarded helper from prefs.ts; wrap saveArea in try/catch and delete the cache on failure.
- **Size:** S · **Confidence:** High (code)
- **Verify by:** Vitest with a throwing storage.

### KL-009 · Known-site sheet (Data integrity, confirmed defect)

Saving a new known site twice quickly creates two sites, and Delete removes a site on a single tap with no confirmation.

- **Where:** `src/ui/siteSheet.ts:34-48`
- **Steps:** Double-tap Save on a new site; tap Delete once.
- **Expected:** One site; delete needs a second tap as the find sheet does.
- **Actual:** Two inserts; immediate delete.
- **Evidence:** Code review.
- **Root cause:** No in-flight flag; no confirm step.
- **Fix:** Disable while saving; reuse the find sheet's two-step delete.
- **Size:** S · **Confidence:** High (code)
- **Verify by:** Vitest with the fake sites service counting add calls.

### KL-010 · Scan worker memory (Performance, suspected defect)

Peak memory in a 2048 x 2048 scan is roughly 265 MB in the water mask alone (six Float64 arrays), plus about 130 MB retained by the worker. iOS may kill the tab mid-scan.

- **Where:** `src/scan/ponds.ts:115-121; src/scan/pipeline.ts:83; src/scan/relief.ts:110`
- **Steps:** Scan a full view on an iPhone with other tabs open.
- **Expected:** Scan completes.
- **Actual:** Suspected crash; arithmetic confirmed.
- **Evidence:** Code review (array sizes). Not measured on a device.
- **Root cause:** Float64 everywhere and intermediates kept alive.
- **Fix:** Uint8 for masks, Float32 elsewhere, free intermediates, sample relief at centres only.
- **Size:** M · **Confidence:** Medium
- **Verify by:** performance.measureUserAgentSpecificMemory or a worker heap log before/after.

### KL-011 · Migrations (Reliability, confirmed defect)

Re-running the older migrations restores the old next_find_seq (number reuse) and functions without search_path, silently undoing the 20261212 fix. This breaks hard rule 6.

- **Where:** `supabase/migrations/20261211_notebook.sql:85-93; 20261211_known_sites.sql:43-44`
- **Steps:** Re-run 20261211_notebook.sql after 20261212.
- **Expected:** No change.
- **Actual:** Old function bodies come back.
- **Evidence:** Code review.
- **Root cause:** Later migrations redefine objects the earlier files still define the old way.
- **Fix:** Make the function bodies in the 20261211 files match the 20261212 versions.
- **Size:** S · **Confidence:** High (code)
- **Verify by:** Apply all three files twice on a Supabase branch and diff pg_get_functiondef.

### KL-012 · Deployment headers (Security, confirmed defect)

No Content-Security-Policy or other security headers. Any injection has unrestricted script and network access to the session token and find locations.

- **Where:** `vercel.json; index.html`
- **Steps:** curl -I the deployment.
- **Expected:** CSP, nosniff, Referrer-Policy, frame-ancestors.
- **Actual:** None set by the repo.
- **Evidence:** vercel.json has no headers block. Live headers not checked (deployment is protected).
- **Root cause:** Never configured.
- **Fix:** Add a headers block: CSP limited to the hosts actually used, X-Content-Type-Options, Referrer-Policy: no-referrer, frame-ancestors none.
- **Size:** M · **Confidence:** High (repo); live site unverified
- **Verify by:** curl -I on a preview; browser console free of CSP violations across the walkthrough.

### KL-013 · All bottom sheets (Accessibility, confirmed defect)

Sheets are not usable dialogs: no accessible name, focus stays on the control behind, Tab moves through the map controls behind the sheet, Escape does not close, focus is not returned.

- **Where:** `src/ui/sheet.ts:27-35`
- **Steps:** Desktop: open Settings, press Tab six times, press Escape.
- **Expected:** Focus moves into the sheet and stays there; Escape closes; focus returns to the Menu button.
- **Actual:** All six Tab stops were outside the sheet (Terrain view, Water, Historic topo, Layers, Compass, My location); Escape did nothing; axe reports aria-dialog-name (serious).
- **Evidence:** Keyboard test t7; axe-core on Settings and Layers.
- **Root cause:** mountSheet only sets role=dialog.
- **Fix:** aria-labelledby the h2, focus the sheet on open, Escape to close, restore focus, set inert on the map UI while open.
- **Size:** M · **Confidence:** High (reproduced)
- **Verify by:** Repeat the keyboard test; axe shows no aria-dialog-name.

### KL-014 · Keyboard order on the map (Accessibility, confirmed defect)

The first 19 Tab stops are the public-site map markers; search and Menu come after them. Open pages leave the map markers and controls reachable behind them.

- **Where:** `src/sites/publicLayer.ts; index.html order`
- **Steps:** Load the app on a desktop and press Tab.
- **Expected:** Search and primary controls first.
- **Actual:** Map, then 19 markers, before any control.
- **Evidence:** Keyboard test t7 tab-order log; audit/screenshots/40-keyboard-focus-1280.jpg
- **Root cause:** #map precedes #ui in the document, and pages do not inert the background.
- **Fix:** Set inert on #map and the map UI while a page or sheet is open; consider placing #ui first in the DOM.
- **Size:** S · **Confidence:** High (reproduced)
- **Verify by:** Repeat tab-order test.

### KL-015 · Buttons, inputs (Accessibility, confirmed defect)

No :focus-visible, :active or :disabled styles on most controls. The search input removes its outline; clip-path clips the browser outline on accent and outline buttons; disabled accent buttons look enabled; taps give no pressed feedback.

- **Where:** `src/styles/base.css:16-39,189`
- **Steps:** Tab to the search field; press and hold Scan view; view a disabled Save.
- **Expected:** Visible focus ring, pressed state, dimmed disabled state.
- **Actual:** None of the three.
- **Evidence:** Code review of base.css; first Tab stop reported NOFOCUS in t7.
- **Root cause:** States were never defined; clip-path hides outlines.
- **Fix:** Add a shared inset focus ring (box-shadow or inner border), an :active tint and a :disabled opacity for .accent, .outline, .btn, .chip-hit and .search.
- **Size:** S · **Confidence:** High
- **Verify by:** Keyboard test shows a focus style on every stop; screenshot of disabled and pressed states.

### KL-016 · Map markers (Accessibility, confirmed defect)

Map markers are smaller than 44 px: candidate reticle 36, known site 28, find 26, public site 24 (measured 24 x 24).

- **Where:** `src/styles/base.css:147,170,251,263`
- **Steps:** Measure the marker buttons.
- **Expected:** 44 x 44 hit area.
- **Actual:** 24 to 36 px.
- **Evidence:** Element size dump in browser test t1.
- **Root cause:** Sizes set to the glyph, not the hit area.
- **Fix:** Keep the glyph size and add a centred 44 px transparent hit area.
- **Size:** S · **Confidence:** High (measured)
- **Verify by:** Re-run the size dump.

### KL-017 · Candidate card in the dock (Visual, confirmed defect)

The expanded candidate card is cut off on the right at 390 px: the score "65" is clipped, the evidence line runs off the edge, and the 3D button is cropped.

- **Where:** `src/ui/dock.ts; src/styles/base.css:60-75`
- **Steps:** Scan near Spiro (35.31, -94.57), tap the candidates bar.
- **Expected:** The whole card is visible inside the viewport.
- **Actual:** Right side of the card is outside the viewport.
- **Evidence:** audit/screenshots/13-dock-expanded-390.jpg
- **Root cause:** Card width in the horizontal track exceeds the visible dock width (card is sized to peek the next card even when there is only one, and the evidence line does not wrap).
- **Fix:** Size cards to the track width minus the peek; let the evidence line wrap or truncate with an ellipsis.
- **Size:** S · **Confidence:** High (screenshot)
- **Verify by:** Screenshot at 320, 375, 390, 430 with 1 and 5 candidates.

### KL-018 · Dock pager and hunt queue (Visual, confirmed defect)

Pager squares are 44 px each with no wrap. A 20-candidate scan needs about 920 px in a 366 px dock, so they run off both edges; a hunt queue can load up to 500 candidates as markers, cards and squares.

- **Where:** `src/styles/base.css:72-73; src/ui/dock.ts:106-119; src/hunt/huntsPage.ts:78-84`
- **Steps:** Scan downtown Tulsa (20 candidates) and expand the dock.
- **Expected:** A bounded pager (for example "3 / 20").
- **Actual:** Overflowing row of squares.
- **Evidence:** Code review; 20-candidate scan seen in audit/screenshots/51-scan-stalled-390.jpg (labels also overlap and clip at the right edge).
- **Root cause:** One 44 px button per candidate.
- **Fix:** Replace the squares with a "n / total" counter and previous/next above about 8 candidates; load hunt queue slices.
- **Size:** M · **Confidence:** High (code), pager overflow itself not screenshotted
- **Verify by:** Screenshot with 20 candidates.

### KL-019 · Rail in landscape (Responsive, confirmed defect)

On a phone in landscape (844 x 390) the six rail buttons do not fit; Sites and 3D view are below the screen with no way to scroll to them. The layout model still assumes three rail buttons.

- **Where:** `src/ui/rail.ts; src/ui/layout.ts:9`
- **Steps:** Rotate the phone.
- **Expected:** All rail buttons reachable.
- **Actual:** Four of six visible.
- **Evidence:** audit/screenshots/r-844x390-home.jpg
- **Root cause:** Fixed vertical stack; RAIL_COUNT = 3 is stale.
- **Fix:** Wrap the rail into two columns when height is short, and update the layout model and its test.
- **Size:** S · **Confidence:** High (screenshot)
- **Verify by:** Screenshot at 844 x 390 and 667 x 375.

### KL-020 · Sheets on tablet and desktop (Responsive, confirmed defect)

Sheets span the full viewport width at every size (measured 2560 px wide at 2560 x 1440), giving 2,000 px wide segmented controls.

- **Where:** `src/styles/base.css:78`
- **Steps:** Open Settings at 1280 px or wider.
- **Expected:** A sheet capped at a readable width.
- **Actual:** Full-width sheet.
- **Evidence:** audit/screenshots/r-1440x900-settings.jpg; r-2560x1440-settings.jpg; sheet size log in t5.
- **Root cause:** No max-width.
- **Fix:** max-width about 520 px, centred, from 768 px up. The app is phone-first, so this is lower priority for its real use.
- **Size:** S · **Confidence:** High (measured)
- **Verify by:** Re-run the responsive matrix.

## P3

### KL-021 · Sign-in (UX, confirmed defect)

Pressing Enter (the keyboard Go key) in the password field does not sign in, and repeat taps on Sign in fire parallel requests.

- **Where:** `src/ui/settings.ts:58-68`
- **Steps:** Fill email and password, press Enter.
- **Expected:** Signs in.
- **Actual:** Nothing happens until the button is tapped.
- **Evidence:** Browser test t6: "enter submits: false".
- **Root cause:** Inputs are not in a form; no in-flight guard.
- **Fix:** Wrap in a form with a submit handler; disable while pending.
- **Size:** S · **Confidence:** High (reproduced)
- **Verify by:** Repeat t6.

### KL-022 · Search (UX, confirmed defect)

Out-of-range coordinates such as "999,999" give no feedback at all.

- **Where:** `src/ui/searchBar.ts`
- **Steps:** Type 999,999 and press Enter.
- **Expected:** A hint that the coordinates are out of range.
- **Actual:** Empty hint, nothing happens.
- **Evidence:** Browser test t3.
- **Root cause:** No message for a parsed-but-invalid input.
- **Fix:** Show "Those coordinates are outside North America."
- **Size:** S · **Confidence:** High (reproduced)
- **Verify by:** Repeat.

### KL-023 · Scan results (UX, confirmed defect)

A scan that finds nothing keeps the previous area's candidates in the dock, and the collapsed bar can keep a stale "Top" line when a new scan has the same count.

- **Where:** `src/ui/scanPanel.ts:67; src/ui/dock.ts:76`
- **Steps:** Scan, pan to a flat area, scan again.
- **Expected:** Dock clears or updates.
- **Actual:** Old candidates remain.
- **Evidence:** Code review.
- **Root cause:** Store is not cleared on empty results; render key uses count and positional ids.
- **Fix:** Clear candidates on an empty result; key the dock on the array reference.
- **Size:** S · **Confidence:** High (code)
- **Verify by:** Vitest on runScan and mountDock.

### KL-024 · Finds and dismissal (Data integrity, confirmed defect)

Dismissing a candidate that is also a saved find makes the find show "Not found in latest scan".

- **Where:** `src/main.ts:90; src/notebook/match.ts:46`
- **Steps:** Save a candidate, dismiss it, rescan.
- **Expected:** Find still matched.
- **Actual:** Find flagged missing.
- **Evidence:** Code review.
- **Root cause:** Dismissed candidates are filtered before matching.
- **Fix:** Match against the unfiltered list, then filter for display.
- **Size:** S · **Confidence:** High (code)
- **Verify by:** Vitest on afterScan.

### KL-025 · Hunt queue (Data integrity, suspected defect)

Hunt-queue candidates are not matched to saved finds, so Save on an already-saved spot creates a duplicate find.

- **Where:** `src/hunt/huntsPage.ts:78`
- **Steps:** Save a hunt candidate that matches an existing find.
- **Expected:** Opens the existing find.
- **Actual:** Second find created.
- **Evidence:** Code review.
- **Root cause:** Queue load skips matchScan.
- **Fix:** Run the same matching as afterScan.
- **Size:** S · **Confidence:** Medium
- **Verify by:** Vitest.

### KL-026 · Hunts page (Functional, suspected defect)

"Scan now" can run two loops after Stop then Scan now; the delete button stays armed ("Tap again to delete") across repaints.

- **Where:** `src/hunt/huntsPage.ts:28,62-75,113-123`
- **Steps:** Stop and restart quickly; arm delete and wait.
- **Expected:** One loop; delete disarms.
- **Actual:** Two loops; stays armed.
- **Evidence:** Code review.
- **Root cause:** Loop keyed on a shared boolean; no disarm timer.
- **Fix:** Use a run token; disarm after 4 s or on any repaint.
- **Size:** S · **Confidence:** Medium
- **Verify by:** Vitest.

### KL-027 · Find sheet (Data integrity, confirmed defect)

Optimistic edits are not rolled back when the save fails; Snapshot and Delete have no in-flight guard (repeat taps can upload duplicate snapshots); notes save only on blur.

- **Where:** `src/notebook/findSheet.ts:70-87,127,141; src/notebook/snapshot.ts:114`
- **Steps:** Fail a PATCH; double-tap Snapshot.
- **Expected:** Roll back with a toast; one snapshot.
- **Actual:** Store keeps the unsaved value; duplicates possible.
- **Evidence:** Code review. Notes-on-close did save in Chromium (PATCH seen in t6); iOS Safari not tested.
- **Root cause:** No rollback or guard.
- **Fix:** Restore the previous value on error; disable buttons while pending; also flush notes in the sheet onClose.
- **Size:** S · **Confidence:** Medium
- **Verify by:** Vitest with a failing fake service.

### KL-028 · Router (Functional, suspected defect)

The in-app Back button pushes a new history entry instead of going back, so an iOS swipe-back reopens the page just closed. Sheets and hunt detail are not in history.

- **Where:** `src/sites/router.ts:36-38`
- **Steps:** Open Sites, tap the back arrow, swipe back.
- **Expected:** Leaves the app or stays on the map.
- **Actual:** Sites reopens.
- **Evidence:** Code review; browser back from #/hunts to #/notebook behaved correctly in t4.
- **Root cause:** Back sets page state, which pushes.
- **Fix:** Use history.back() when the previous entry is ours.
- **Size:** S · **Confidence:** Medium
- **Verify by:** Playwright history test.

### KL-029 · Error wording (UX, confirmed defect)

HTTP errors are reported as "offline". In the local preview the 3D page said "Offline. The point cloud needs a connection." when /api/pointclouds returned 404; a 429 or 500 from USGS tells the user they are offline.

- **Where:** `src/elevation/tiles.ts:50-51; src/elevation/coverage.ts:37; src/pointcloud/page.ts`
- **Steps:** Open 3D view when the API is unavailable.
- **Expected:** "Service unavailable, try again."
- **Actual:** "Offline."
- **Evidence:** audit/screenshots/23-3d-390.jpg
- **Root cause:** Any non-OK response maps to offline.
- **Fix:** Add an "unavailable" code distinct from offline; guard res.json().
- **Size:** S · **Confidence:** High (reproduced for 3D)
- **Verify by:** Vitest with a 500 response.

### KL-030 · 3D view (Reliability, suspected defect)

three.js geometries are re-created every animation frame without disposal, dispose() misses frame geometries and the marker material, the load cannot be cancelled, a scene start-up failure is swallowed, and the point cap can be exceeded about four-fold.

- **Where:** `src/pointcloud/scene.ts:72-88,173-182; src/pointcloud/page.ts:149-170; src/pointcloud/read.ts:49`
- **Steps:** Open and close 3D repeatedly; toggle Exploded.
- **Expected:** Stable memory.
- **Actual:** Suspected leak.
- **Evidence:** Code review. 3D could not be exercised here (needs the Vercel function).
- **Root cause:** Missing dispose and abort paths.
- **Fix:** Dispose before clear; add try/catch with the unavailable message; abort handle; enforce the cap with typed arrays.
- **Size:** M · **Confidence:** Medium
- **Verify by:** renderer.info.memory before and after ten open/close cycles.

### KL-031 · Computed views (Performance, confirmed defect)

Superseded render requests are still fully computed in the worker; a new canvas up to 2200 x 2200 is allocated per render; the detail handler has no try/catch so a throw leaves the candidate sheet on "Reading the scan...".

- **Where:** `src/map/computedLayer.ts:40,64-67; src/scan/worker.ts:52-86`
- **Steps:** Drag the sun-angle slider quickly.
- **Expected:** Only the latest request is computed.
- **Actual:** Each is computed in turn.
- **Evidence:** Code review.
- **Root cause:** No "latest id" check before compute.
- **Fix:** Bail early when superseded; reuse one canvas; wrap detail in try/catch.
- **Size:** S · **Confidence:** High (code)
- **Verify by:** Count compute calls in a Vitest worker test.

### KL-032 · Store subscribers (Performance, confirmed defect)

JSON.stringify of all finds runs on every store update (including every compass tick); the notebook rebuilds and loses scroll on any find change; the topo-year slider re-adds the raster source on every tick.

- **Where:** `src/notebook/notebookPage.ts:18; src/hunt/drawArea.ts:41; src/profile/profileTool.ts:66; src/map/contextLayers.ts:86-93`
- **Steps:** Turn on My location with the notebook loaded; drag the topo year.
- **Expected:** Work only when relevant state changes.
- **Actual:** Runs every update.
- **Evidence:** Code review.
- **Root cause:** Subscribers do not check the page first; no debounce.
- **Fix:** Check page/sheet before diffing; debounce the year slider by 200 ms.
- **Size:** S · **Confidence:** High (code)
- **Verify by:** Profiler; unit test call counts.

### KL-033 · Known-site links (Security, confirmed defect)

Imported source_url values go into href without checking the scheme, so a research CSV containing javascript: becomes a tappable link.

- **Where:** `src/ui/siteSheet.ts:52; src/data/importSites.ts:81-82`
- **Steps:** Import a CSV with source_url = javascript:alert(1).
- **Expected:** Only http(s) links are kept.
- **Actual:** Any scheme is accepted.
- **Evidence:** Code review.
- **Root cause:** No validation at import or render.
- **Fix:** Keep only ^https?:// in both places.
- **Size:** S · **Confidence:** High (code); exploitability browser-dependent
- **Verify by:** Vitest on importSites.

### KL-034 · Hunt worker SQL (Reliability, confirmed defect)

A tile that crashes the worker is re-queued forever (the 3-try limit lives only in hunt_submit); hunt size is enforced only on the client.

- **Where:** `supabase/migrations/20261213_hunts.sql:147-178`
- **Steps:** A tile that times out every run.
- **Expected:** Marked failed after three tries; server-side cap.
- **Actual:** Retried daily; unlimited tiles accepted.
- **Evidence:** Code review.
- **Root cause:** Reclaim path ignores attempts; hunt_create trusts its input.
- **Fix:** Fail the tile at attempts >= 3 in the reclaim update; cap jsonb_array_length and validate bboxes in hunt_create; confirm sign-ups are disabled in Supabase Auth.
- **Size:** M · **Confidence:** High (code)
- **Verify by:** SQL test on a Supabase branch.

### KL-035 · Accent use (Visual, design recommendation (rule in CLAUDE.md))

The accent fill is used for selected states as well as the primary action, against the project rule of one accent per screen. Home shows two (terrain chip and Scan view); Settings shows five at once (Notebook, Gunmetal, Feet, Decimal, Normal); an expanded dock shows Scan view and Save.

- **Where:** `src/styles/base.css; src/ui/sheet.ts segment; src/ui/rail.ts`
- **Steps:** Open Settings.
- **Expected:** One accent fill; selected states use a brighter hairline.
- **Actual:** Five accent fills.
- **Evidence:** audit/screenshots/04-settings-390.jpg; 03-home-390.jpg; 13-dock-expanded-390.jpg
- **Root cause:** Selected state shares the .accent treatment.
- **Fix:** Selected = brighter 1 px outline plus text colour (as the Water chip already does when on); keep the fill for Scan view, Save, Sign in.
- **Size:** M · **Confidence:** High (screenshot)
- **Verify by:** Screenshots of Home, Settings, Layers.

### KL-036 · Scan view button (Visual, confirmed defect)

The icon and label in Scan view (and Save, 3D) are misaligned: the icon sits about 4 px above the text baseline with no gap between them. With the dock expanded, Scan view floats mid-screen above the card.

- **Where:** `src/ui/dock.ts:70; src/styles/base.css`
- **Steps:** Look at the Scan view button.
- **Expected:** Icon and label centred on one line with an 8 px gap.
- **Actual:** Icon high and touching the label.
- **Evidence:** audit/screenshots/03-home-390.jpg; 13-dock-expanded-390.jpg
- **Root cause:** Button is not an inline-flex row with align-items: center and gap.
- **Fix:** display: inline-flex; align-items: center; gap: 8px on .accent/.outline with an icon; hide or dock the scan button while cards are expanded.
- **Size:** S · **Confidence:** High (screenshot)
- **Verify by:** Screenshot.

### KL-037 · Map attribution (Visual, confirmed defect)

The attribution control is MapLibre's default rounded pill in a different typeface, sitting under the coordinates and overlapping candidate labels. It is the only rounded element in the app.

- **Where:** `src/map/map.ts; MapLibre default CSS`
- **Steps:** Look at the home screen.
- **Expected:** A chamfered 5 px chip in Geist Mono, placed bottom-left, or a compact "i" that expands.
- **Actual:** Rounded grey pill at left-centre.
- **Evidence:** audit/screenshots/03-home-390.jpg; 12-scan-done-390.jpg
- **Root cause:** Default control styling and position.
- **Fix:** Restyle .maplibregl-ctrl-attrib to the chip treatment and move it to the bottom edge above the safe area.
- **Size:** S · **Confidence:** High (screenshot)
- **Verify by:** Screenshot.

### KL-038 · Sheets over the rail (Visual, confirmed defect)

Sheets are 90% opaque with no blur, so the rail buttons and the coordinate chip read through the sheet content (the Layers button sits visibly on top of the sheet edge).

- **Where:** `src/styles/base.css:78,185`
- **Steps:** Open Settings or Layers.
- **Expected:** Sheet content is not competing with controls behind it.
- **Actual:** Ghosted rail icons behind the right side of the sheet.
- **Evidence:** audit/screenshots/04-settings-390.jpg; 06-layers-390.jpg; 26-field-notice-390.jpg
- **Root cause:** Translucent panel colour reused for a large surface.
- **Fix:** Use an opaque panel colour for sheets (keep 90% for small map chips), or hide the rail while a sheet is open.
- **Size:** S · **Confidence:** High (screenshot)
- **Verify by:** Screenshot.

### KL-039 · Layers sheet length (UX, design recommendation)

The Layers sheet is 1,763 px of content in a 658 px sheet, with four paragraphs of explanation between the terrain view and its sliders and seven identical Show/Hide pairs with no group labels.

- **Where:** `src/ui/layersSheet.ts`
- **Steps:** Open Layers and scroll.
- **Expected:** Controls first; help on demand.
- **Actual:** About 2.7 screens of scrolling.
- **Evidence:** audit/screenshots/06-layers-390.jpg; 07-layers-bottom-390.jpg; scrollHeight log in t2
- **Root cause:** Help text is inline and permanent.
- **Fix:** Collapse explanations behind an "About this view" row; turn Show/Hide pairs into one toggle row each; move Detail area into its own sub-sheet.
- **Size:** M · **Confidence:** High (measured)
- **Verify by:** scrollHeight under 1,100 px at 390 x 844.

### KL-040 · First-launch and Laws copy (Wording, confirmed defect)

The copy says "nothing leaves this phone unless you export it yourself", but saved finds, notes and snapshots are stored in Supabase, and scans send the scanned box to USGS and other public services.

- **Where:** `src/ui/legal.ts`
- **Steps:** Read the first-launch screen.
- **Expected:** Accurate statement of what is stored where.
- **Actual:** Overstates local-only storage.
- **Evidence:** audit/screenshots/02-first-launch-390.jpg
- **Root cause:** Copy predates the notebook.
- **Fix:** "KLIDAR never shares locations. Finds are kept in your private account; nothing is published or sent to anyone else unless you export it yourself."
- **Size:** S · **Confidence:** High
- **Verify by:** Read the screen.

### KL-041 · Candidate "Maps" button (Privacy, design recommendation)

The Maps button opens Apple Maps at the candidate's exact coordinates with no privacy note. It is on-tap only, but it hands a location to a third party and makes navigating to the spot easy, which sits uneasily with hard rules 1 and 3.

- **Where:** `src/ui/candidateSheet.ts:27,139-140`
- **Steps:** Open a candidate, tap Maps.
- **Expected:** A one-line notice or confirm, as exports have.
- **Actual:** Opens immediately.
- **Evidence:** audit/screenshots/15-candidate-sheet-bottom-390.jpg
- **Root cause:** No notice was specified in M1.
- **Fix:** Add the same privacy notice used before exports, or remove the button. Product decision for Colin.
- **Size:** S · **Confidence:** High
- **Verify by:** Manual.

### KL-042 · Small visual defects (Visual, confirmed defect)

(a) The search clear button is the browser's blue native X. (b) "All cultural periods" is truncated to "All cultural period:" in its select at 390 px. (c) In the field notice the hint paragraph touches the first rule with no gap. (d) The toast is nowrap with no max-width, so long messages run off both edges. (e) The second row of the terrain-view segment has a doubled top border. (f) Law cards on first launch show broken top-left and right border corners.

- **Where:** `src/styles/base.css; src/sites/pages.ts; src/ui/searchBar.ts; src/field/fieldSheet.ts`
- **Steps:** See screenshots.
- **Expected:** Clean edges and spacing.
- **Actual:** As described.
- **Evidence:** audit/screenshots/08-search-results-390.jpg; 17-sites-390.jpg; 26-field-notice-390.jpg; 06-layers-390.jpg; 02-first-launch-390.jpg
- **Root cause:** Individual CSS gaps.
- **Fix:** Style ::-webkit-search-cancel-button in the theme text colour; stack the three selects full-width; add margin; toast max-width calc(100vw - 32px) with wrapping; collapse the segment border; fix the card border clip.
- **Size:** S · **Confidence:** High (screenshots); toast overflow from code
- **Verify by:** Screenshots.

### KL-043 · Colours, type and spacing tokens (Design system, confirmed defect)

Raw colours bypass the theme (#E8D27A, #E8A87A, #F2B8A0 with an undefined --warn, #D9E8FF hard-coded in four JS files, #E0B25C, #9AA3AD), so the Night ops, Olive drab and Basalt schemes do not reach those elements. Font sizes run from 9 to 20 px with no scale; spacing has no tokens; the theme-color meta never updates.

- **Where:** `src/styles/base.css:171-365; src/hunt/drawArea.ts:12; src/profile/profileTool.ts:15; src/field/positionLayer.ts:42; src/map/computedLayer.ts:98; src/map/wellsLayer.ts:48`
- **Steps:** Switch to Night ops and draw a profile line.
- **Expected:** Line uses the scheme accent.
- **Actual:** Stays Gunmetal blue.
- **Evidence:** Code review.
- **Root cause:** Tokens exist for the core palette only.
- **Fix:** Add --known, --find, --warn, a 5-step type scale and a 4 px spacing scale; read the accent from CSS variables in JS.
- **Size:** M · **Confidence:** High (code)
- **Verify by:** grep for raw hex outside themes.ts returns none.

### KL-044 · Start-up bundle (Performance, confirmed defect)

The start-up script is 1,378 kB (398 kB gzip) and the stylesheet 262 kB (34 kB gzip, almost all augmented-ui). Lighthouse mobile: performance 71, Total Blocking Time 2,160 ms, Time to Interactive 7.0 s, about 261 kB of unused JavaScript.

- **Where:** `src/main.ts; vite.config.ts`
- **Steps:** Run Lighthouse on the production build.
- **Expected:** TBT under 600 ms; main chunk under about 900 kB.
- **Actual:** As measured.
- **Evidence:** Lighthouse run on the local production build (throttled mobile).
- **Root cause:** Everything is imported statically in main.ts; no manualChunks.
- **Fix:** Dynamic-import the notebook, hunts, accuracy, export (fflate) and offline modules; split maplibre into its own chunk.
- **Size:** M · **Confidence:** High (measured)
- **Verify by:** Lighthouse before/after.

### KL-045 · Tooling (Production readiness, confirmed defect)

No lint step; TypeScript runs with strict only (no noUncheckedIndexedAccess or noUnusedLocals); npm audit reports 2 critical and 1 moderate advisories in the Vitest toolchain (dev only); five source files have no test (scan/worker, scan/template, scan/candidates, pointcloud/worker, pointcloud/scene); no browser-level test in CI.

- **Where:** `package.json; tsconfig.json; .github/workflows/ci.yml`
- **Steps:** npm audit; inspect CI.
- **Expected:** Clean audit, lint and one smoke test in CI.
- **Actual:** As described.
- **Evidence:** npm audit output; CI file.
- **Root cause:** Not yet set up.
- **Fix:** Upgrade Vitest when a non-breaking fix exists (or accept as dev-only); add noUnusedLocals; add one Playwright smoke test.
- **Size:** M · **Confidence:** High
- **Verify by:** npm audit; CI run.

## P4

### KL-046 · Duplicate and dead code (Code quality, confirmed defect)

Duplicates: compassPoint (layersSheet.ts, field/geo.ts), fmt (dock.ts, candidateSheet.ts), three metres-per-degree constants (111000, 111195, 111320), service run/check boilerplate, page shell in three files, two lightboxes, the OAS phone literal beside OAS_PHONE, "19 public sites" literal. Dead: formatLatLng, sheet "search", terrainLo/terrainHi, camera icon, CHIPS_W, COORDS_H.

- **Where:** `several`
- **Steps:** grep.
- **Expected:** One definition each.
- **Actual:** As listed.
- **Evidence:** Code review.
- **Root cause:** Organic growth.
- **Fix:** Consolidate into src/geo and src/ui helpers; delete unused exports.
- **Size:** S · **Confidence:** High
- **Verify by:** tsc with noUnusedLocals; grep.

### KL-047 · Units setting (Functional, confirmed defect)

The Feet/Meters setting is not saved between launches and only changes the GPS distance; every other measurement stays in metres.

- **Where:** `src/state/prefs.ts:4; src/notebook/findSheet.ts:52-53`
- **Steps:** Pick Feet, reload.
- **Expected:** Persisted and applied everywhere, or removed.
- **Actual:** Resets; mostly ignored.
- **Evidence:** Code review; Settings shows Feet selected while cards read "43 m across".
- **Root cause:** Half-implemented.
- **Fix:** Persist it and route all lengths through one formatter, or remove the control.
- **Size:** M · **Confidence:** High
- **Verify by:** Vitest on the formatter.

### KL-048 · Smaller hardening items (Security, confirmed defect)

Snapshot bucket has no size or MIME limit; the CSV formula guard misses leading tab and carriage return; recently viewed tile URLs stay cached after sign-out; Google Fonts loads on every start.

- **Where:** `supabase/migrations/20261211_notebook.sql:96-97; src/notebook/export.ts:15; public/sw.js:110-120; index.html:15-17`
- **Steps:** Code review.
- **Expected:** Limits set; guard complete; cache cleared on sign-out; fonts self-hosted.
- **Actual:** As described.
- **Evidence:** Code review.
- **Root cause:** Not yet done.
- **Fix:** file_size_limit and allowed_mime_types on the bucket; /^[=+\-@\t\r]/; delete klidar-recent-tiles on sign-out; self-host Geist.
- **Size:** S · **Confidence:** High (code)
- **Verify by:** Unit tests; network log shows no fonts.googleapis.com.

### KL-049 · Smaller accessibility items (Accessibility, confirmed defect)

role=listitem on buttons removes the button role (axe: aria-allowed-role x19); search results respond to mousedown only; the scramble effect feeds glyph noise into role=status regions; flyTo, smooth scroll and the direction arrow ignore reduced motion; pages nest header and main landmarks; side safe-area insets are missing on pages.

- **Where:** `src/ui/searchBar.ts:47-62; src/notebook/notebookPage.ts:46; src/sites/pages.ts:98; src/ui/scramble.ts:21; src/main.ts:68-105`
- **Steps:** Run axe on Sites.
- **Expected:** No violations.
- **Actual:** aria-allowed-role, landmark warnings.
- **Evidence:** axe-core output in t7.
- **Root cause:** Roles added for list semantics.
- **Fix:** Wrap buttons in li elements; use click; set aria-hidden on scrambling text with a stable label; honour prefers-reduced-motion in map moves.
- **Size:** S · **Confidence:** High (axe)
- **Verify by:** axe-core clean on all six screens.

### KL-050 · Scan engine consistency (Reliability, suspected defect)

A pinned detail area can be drawn from a grid that only partly covers it; views differ before and after a scan (smoothed versus raw grid); older tiles are opened one at a time when the newest has voids; proj4 strings are re-parsed on every conversion.

- **Where:** `src/scan/renderer.ts:63-64; src/scan/worker.ts:64; src/elevation/read.ts:43; src/geo/utm.ts:7-15`
- **Steps:** Code review.
- **Expected:** Consistent grids; cached converters.
- **Actual:** As described.
- **Evidence:** Code review.
- **Root cause:** Edge conditions.
- **Fix:** Require full coverage for a pinned window; cache one proj4 converter per zone; stop opening tiles once holes are negligible.
- **Size:** S · **Confidence:** Medium
- **Verify by:** Vitest.
