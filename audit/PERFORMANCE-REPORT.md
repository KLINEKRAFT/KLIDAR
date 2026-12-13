# Performance report

## Measured

Lighthouse, mobile profile with throttling, against the local production build:

| Metric | Value |
| --- | --- |
| Performance score | 71 |
| First Contentful Paint | 1.5 s |
| Largest Contentful Paint | 1.5 s |
| Cumulative Layout Shift | 0.008 |
| Speed Index | 2.5 s |
| Total Blocking Time | **2,160 ms** |
| Time to Interactive | **7.0 s** |
| Main-thread work | 5.9 s |
| Page weight | 1,652 KiB |
| Unused JavaScript | about 261 KiB |

Interaction to Next Paint was not measured (it needs field data or a scripted interaction trace).

Build output:

| File | Size | Gzip |
| --- | --- | --- |
| `index-*.js` (start-up) | 1,378 kB | 398 kB |
| `scene-*.js` (three.js, lazy) | 546 kB | 136 kB |
| `index-*.css` | 262 kB | 34 kB |
| scan worker | 230 kB | |
| `registry-*.js` (site profiles, lazy) | 172 kB | 26 kB |
| `laz-perf.wasm` (lazy) | 214 kB | 74 kB |

Other measurements:

- One scan of a 390 x 844 view near Spiro took 36 s in the test container, most of it downloading elevation tiles (57 range requests to the USGS bucket on first load).
- `public/site-media` is 11 MB of photographs, loaded only on site pages.
- Boot overlay holds for at least 1.2 s by design.

## Findings

- **KL-044 (measured):** start-up script too large; everything is imported statically from `src/main.ts`. three.js, geotiff and the site registry are already lazy, which is good.
- **KL-010 (calculated, not measured):** scan worker peak memory around 265 MB plus about 130 MB retained.
- **KL-031, KL-032 (code):** superseded renders still computed; `JSON.stringify` of all finds on every store update; undebounced topo-year slider.
- **KL-005 (code):** no timeouts on elevation requests.
- The 262 kB stylesheet is almost entirely `augmented-ui.min.css`.
- Google Fonts is a render-path third party; self-hosting removes two connections (KL-048).

## Suspected, not measured

iOS memory kills during scans, three.js leaks (KL-030), and canvas memory pressure from per-render canvases.

## Not measured

Database response times and real-device performance.

## After the fixes (2026-12-12, merged build)

Lighthouse, same mobile profile, five runs each, alternating, both builds served by `vite preview` on the same machine. Another browser test was running at the same time, so single runs are noisy; medians are the fair figure.

| Metric | Baseline build (`e94f543`) | Current build | Change |
| --- | --- | --- | --- |
| Performance score (5 runs) | 74, 71, 56, 55, 71 | 72, 72, 72, 58, 58 | |
| Performance score (median) | 71 | 72 | flat |
| Total Blocking Time (median) | 2,275 ms | 1,870 ms | about 18% lower, within noise |
| Time to Interactive (median) | 7.1 s | 6.7 s | flat |
| First Contentful Paint (median) | 1.5 s | 1.5 s | flat |

**Start-up performance did not measurably improve, and it was not expected to:** the start-up bundle (KL-044) is still open. An earlier comparison that showed the current build as slower was a measurement error (one build was served compressed and the other was not).

| File | Baseline | Current |
| --- | --- | --- |
| `index-*.js` | 1,378 kB | 1,388 kB (includes the long-press menu from main) |
| `index-*.css` | 262 kB | 265 kB |
| scan worker | 230 kB | 231 kB |

What did change, with measurements:

| Item | Before | After | How measured |
| --- | --- | --- | --- |
| Water mask on a 2048 x 2048 grid (KL-010, part) | 356 MB peak, 613 ms | 269 MB peak, 505 ms, identical output | Node, max RSS, same input, output count and hash compared |
| Replaced render requests (KL-031) | every queued view computed | only the newest computed | unit test |
| Canvas per computed view (KL-031) | new canvas up to 2,200 x 2,200 each time | one canvas reused | unit test |
| Notebook serialising all finds (KL-032) | on every store update | only when the finds change and the page is open | unit test |
| Topo-year slider (KL-032) | a tile-source swap per step | one swap after 200 ms | unit test |
| Stalled elevation request (KL-005) | waits for ever | times out | unit test |
| 3D view line geometry (KL-030, part) | never freed | freed on rebuild and close | unit test |

Still not measured: Interaction to Next Paint, database response times, real-device performance, iOS memory during a scan. A live scan could not be timed again: the USGS tile index was timing out during the final checks.

## Second round (2026-12-12)

**What is in the start-up script.** From a source-mapped build, by size of source: maplibre-gl 1,033 kB, proj4 256 kB (plus wkt-parser 43 kB and mgrs 20 kB), fflate 93 kB, and the app's own code about 470 kB (ui 98, notebook 45, scan 43, map 34, hunt 27, sites 23, the rest smaller). maplibre-gl and proj4 are needed before the map can draw. Lazy-loading the app's pages would remove well under a tenth of the download, so KL-044 is left open rather than half done.

**USGS index timing.** The same lookup, called three times from the page: 200 in 26.8 s, failed at 29.3 s (the gateway's 504 has no CORS header, so the browser reports a failed request), 200 in 9.6 s. The lookup now asks a second time (KL-072). With that, a scan near 35.312, -94.569 finished in 24 s although one lookup in the run failed.

**Not re-measured:** Lighthouse. Nothing in this round changes start-up.

