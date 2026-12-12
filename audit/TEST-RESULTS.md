# Test results

## Commands run

| Command | Result |
| --- | --- |
| `git rev-parse HEAD` | `e94f543b1df18d5c53e373c70bdf7af242e5296f`, working tree clean |
| `npm ci` | ok |
| `npm test` | 93 files, 648 tests, all passing, 22.5 s |
| `npm run build` | `tsc --noEmit` clean; Vite built in 5.6 s with a chunk-size warning |
| `npm audit` | 3 advisories (2 critical, 1 moderate), all in the Vitest toolchain (tinypool), dev only |
| `npx vite preview` + Playwright (Chromium) | scripts t1 to t9, summarised below |
| `npx lighthouse` (mobile, throttled) | performance 71, accessibility 100, best practices 100 |
| axe-core 4 (WCAG 2.0 to 2.2 A and AA, best practice) | see `ACCESSIBILITY-REPORT.md` |

## Browser walkthrough (390 x 844 at 2x unless noted)

| Flow | Result | Evidence |
| --- | --- | --- |
| Boot and first-launch acknowledgement | Pass | 01, 02 |
| Home map, terrain tiles | Pass. Occasional CORS failures on single USGS tiles (upstream errors without CORS headers) | 03 |
| Settings, Layers | Open and scroll. Escape does not close; focus stays behind | 04 to 07 |
| Search: "Spiro, OK", coordinates | Pass | 08 to 10 |
| Search: nonsense, script tag | Handled: "No place found" hint, no injection | t3 log |
| Search: `999,999` | **Fail**: no feedback (KL-022) | t3 log |
| Scan near Spiro, 5 rapid extra taps | Pass: one scan, 1 candidate, 36 s | 11, 12 |
| Dock and candidate card | **Fail**: card clipped on the right (KL-017) | 13 |
| Candidate detail sheet | Pass: four hillshades, cross-sections, evidence | 14, 15 |
| Save while signed out | Pass: "Sign in from Settings to save finds" | 16 |
| Sites list, site detail, unknown slug, nonsense route | Pass: "Site not found"; unknown route falls back to the map | 17 to 19 |
| Notebook and Hunts signed out | Pass: sign-in prompt | 20, 21 |
| 3D view | **Not testable locally** (needs `/api/pointclouds`); shows "Offline" for a 404 (KL-029) | 22, 23 |
| Profile tool | Pass: 500 m line, relief and reading | 24, 25 |
| My location notice, Offline areas, Laws | Pass | 26 to 28 |
| Sign in (mocked backend) | Pass by button; **Enter does not submit** (KL-021) | 30, 31 |
| Notebook list (mocked, 2 finds, one with a 900-character note) | Pass | 32 |
| Tap a find in the notebook | **Fail**: sheet opens behind the page (KL-001) | 33 |
| Find sheet from the map; notes saved when closed by tapping outside | Pass in Chromium (PATCH sent) | 34 |
| Offline: search | Pass: "Can't reach place search. Coordinates and sections still work." | 52 |
| Offline: reload | Pass: app shell loads from the service worker | t8 log |
| No coverage (27.0, -90.0) | Pass: "No 1 m lidar here yet", nearest coverage 241 km N | 53 |
| Scan in downtown Tulsa | 20 candidates on buildings; labels overlap and clip at the edge (KL-018) | 51 |

## Not tested, and why

- Elevation API failure and stalled requests inside the scan worker: Playwright interception did not reach worker fetches. Findings KL-005 and KL-006 rest on code reading.
- Real saves, snapshots, exports, hunts, expired sessions: would need the production Supabase project. Only a mocked backend was used.
- File import of known sites and photo upload: not exercised in the browser; covered by unit tests.
- iOS Safari and the installed home-screen app.

## Source files with no unit test

`src/scan/worker.ts`, `src/scan/template.ts`, `src/scan/candidates.ts`, `src/pointcloud/worker.ts`, `src/pointcloud/scene.ts`.
