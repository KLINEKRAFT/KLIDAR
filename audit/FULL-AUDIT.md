# KLIDAR full audit

2026-12-12, commit `e94f543b1df18d5c53e373c70bdf7af242e5296f`, branch `claude/youthful-meitner-t9scwb`, working tree clean at the start. No application source was modified. This file is the index; detail lives in the linked reports.

## 1. Discovery

**Purpose.** A private, single-user, phone-first web app for studying 1 m bare-earth lidar for possible mounds and earthworks. Saved to an iPhone home screen. Not a public product.

**Stack.** Vite 6, TypeScript 5.9 (strict), no framework (plain DOM via `src/ui/dom.ts`), MapLibre GL 5, geotiff.js, proj4, fflate, three.js and laz-perf (lazy), augmented-ui CSS. Supabase for auth, tables and a private bucket. Vercel static hosting plus four functions. Vitest 3 with jsdom. About 11,500 lines of source and 93 test files.

**Routes.** `''` map, `#/sites`, `#/sites/<slug>`, `#/notebook`, `#/hunts`, `#/3d` (falls back to the map on a cold load). Unknown hashes fall back to the map.

**Sheets.** layers, settings, site, accuracy, candidate, laws, find, export, field, offline, profile.

**Other overlays.** boot, first launch, no-coverage, scan panel, hunt draw, profile draw, two lightboxes, toast, status.

**API functions.** `/api/proxy` (unused), `/api/territories`, `/api/pointclouds`, `/api/hunt-work` (also a daily cron).

**Database.** `known_sites`, `finds`, `find_sightings`, `find_snapshots`, `find_counters`, `hunts`, `hunt_tiles`, `hunt_candidates`, `hunt_worker`; bucket `find-snapshots`.

**Incomplete or placeholder.** Units setting (KL-047); the `'search'` sheet name is never mounted; `VIA_PROXY = false` leaves the proxy dead; the roadmap lists the OAS report and engine tuning as not started.

**Existing tests.** Strong unit coverage of the engine, services and screens with fakes. No browser-level tests; five files untested (see `TEST-RESULTS.md`).

## 2. Code audit

Build, type-check and tests are clean. 50 issues recorded in `issues.json` and `BUG-REPORT.md`. Themes:

- **Stacking and state races:** KL-001, KL-003, KL-023, KL-026.
- **Unbounded waits and all-or-nothing reads:** KL-005, KL-006.
- **Unguarded storage:** KL-008.
- **Missing in-flight guards:** KL-009, KL-021, KL-027.
- **Duplication and dead code:** KL-046.

## 3 and 4. Browser, edge-case and failure testing

See `TEST-RESULTS.md`. Console was clean apart from occasional upstream CORS errors on single USGS tiles.

## 5, 7, 12. Design and experience

See `UI-UX-CRITIQUE.md`.

## 6. Responsive

See `RESPONSIVE-TESTING.md`.

## 8. Accessibility

See `ACCESSIBILITY-REPORT.md`.

## 9. Performance

See `PERFORMANCE-REPORT.md`.

## 10. Security

See `SECURITY-REPORT.md`.

## 11. Design system

See `DESIGN-SYSTEM-REVIEW.md`.

## 13 to 16. Issues, scorecard, roadmap

`issues.json`, `BUG-REPORT.md`, `SCORECARD.md`, `IMPLEMENTATION-PLAN.md`.

## Method notes

- Browser tests ran on the production build served by `vite preview`, in Playwright Chromium, with phone emulation at 390 x 844 and 2x.
- The signed-in notebook was tested with a second build pointed at a fake backend whose responses were supplied by the test. No production data was read or written.
- Screenshots are JPEG to keep the repository small.
- Each issue is labelled confirmed defect, suspected defect or design recommendation, with a confidence level.
