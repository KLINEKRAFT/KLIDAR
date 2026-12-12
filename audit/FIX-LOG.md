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

## Side effects noticed

- With sheets now visible over pages, the sheet's 90% transparency lets the page behind show through (KL-038, Phase 4). See `screenshots/after/KL-001-find-sheet-from-notebook-390.jpg`.
