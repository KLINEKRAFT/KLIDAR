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
