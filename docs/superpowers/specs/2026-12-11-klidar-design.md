# KLIDAR design

2026-12-11 · Colin Kline · Live copy: https://claude.ai/artifact/RWVLSFjxSiEd1kdtHpfXT9

KLIDAR is a private, phone-first web app for browsing bare-earth lidar terrain across North America, flagging possible Native American mounds and earthworks, and keeping a private record of finds. Repo: KLINEKRAFT/KLIDAR. Hosting: Vercel.

## Intent

Colin wants to browse bare-earth terrain anywhere in North America from his phone, spot possible mounds and earthworks, and keep a private record of what he finds. It is a personal research tool, driven by an interest in the history of the region's Indigenous peoples. Colin is new to lidar, so the app must make terrain readable without GIS expertise.

## Goals

- Full-screen map that shows lidar-derived terrain (hillshade, local relief, slope, sky view) wherever public data exists.
- Scan view: run a mound finder on what is on screen and drop ranked candidates.
- Judge candidates with context layers: water, historic topo maps, aerial photos, soils.
- Private notebook: save finds with coordinates, terrain snapshot, notes, confidence, status and the likely non-archaeological explanation.
- Export finds as KML, GeoJSON, CSV, and a one-page report for the Oklahoma Archeological Survey.
- Later in v1: 3D point-cloud view of a candidate.

## Non-goals (for now)

- Field use: offline maps, GPS, directions to a marker. The design must not block adding these later.
- Multiple users, accounts, sharing.
- Native iOS app or App Store.
- Mexico (public lidar too sparse).

## Anti-goals

- Anything that publishes or shares candidate locations. The app must never become a looting map.
- Presenting a candidate as a confirmed site. Every flag is a possibility, shown with its alternative explanation.
- Monthly server bills for an idle personal tool.

## Constraints

- Solo builder, no local dev environment: GitHub repo plus Vercel deploys, edits via Claude.
- iPhone first: Safari and home-screen app, 44 px touch targets, safe-area insets.
- Free public data first. Any service needing a key is called from a server function.
- iOS memory: keep scan grids at or under 2048 x 2048 cells (16 MB per Float32 grid); the tab is killed near 2 GB.

## Approaches considered

**A. Phone does the work (chosen).** Installable web app. Map and layers render on the phone; the scan runs in a background worker on the visible area. Thin Vercel functions proxy and cache data. The later hunt mode is a separate worker that reuses the same scan code across a county. Trade-off: a phone scan covers about 1 to 2 km across, which suits browsing.

**B. Server does the work.** A Python server runs every scan. Makes hunt mode easy but needs an always-on paid server and slows everyday browsing. Not chosen.

**C. Native iPhone app.** Best performance, but needs a Mac setup and the App Store. Ruled out.

## Architecture

### Front end

- Progressive web app, Vite build, deployed on Vercel.
- MapLibre GL JS map. Terrain imagery comes from the data proxy or is computed on the phone.
- Scan: fetch raw elevation for the view at 1 m in its native projected CRS (never Web Mercator pixels, which are about 0.81 m at Tulsa's latitude), run the pipeline in a Web Worker, return ranked candidates.

### Data sources

| Need | United States | Canada |
| --- | --- | --- |
| Raw elevation for scans | USGS Seamless 1 m DEM (S1M) Cloud Optimized GeoTIFFs on the public prd-tnm bucket, read by range requests; 1/3 arc-second COGs at low zoom | NRCan HRDEM Mosaic 1 m COGs, found through its STAC API |
| Terrain imagery | 3DEP Elevation ImageServer (multidirectional hillshade, slope) as quick visuals and S1M gap fill | NRCan precomputed hillshade COGs |
| Point clouds (later) | 3DEP Entwine Point Tiles, usgs-lidar-public bucket | NRCan COPC point clouds |
| Water | USGS NHD / NHDPlus HR services | To verify |
| Historic maps | USGS topoView historical topo (1884 to 2006) | To verify |
| Aerial photos | USDA NAIP (host migrating to a new USDA server) | To verify |
| Soils | USDA SSURGO via Soil Data Access | n/a |
| Territory context | Native Land Digital API (key, Data Sovereignty Treaty terms; whether territories are still served must be tested) | Same |

CORS is unconfirmed on every endpoint. Each source goes direct from the phone if CORS passes, otherwise through the proxy.

### Scan engine

Ported from the August v0.7 Terrain Scan, kept in one shared module so the phone and the future hunt worker run identical code.

- Fill no-data holes, light smoothing.
- Local relief model at three scales (kernel sizes tuned during build).
- Blob detection on positive relief; shape metrics: size, height, circularity, rectangularity, elongation, flat summit, surrounding ditch.
- Persistence across 8 sun directions and across scales.
- Target: 0.5 to 4 m of relief, 8 to 60 m across. Large mounds are already recorded.
- Context penalties: on or next to NHD drainage (pond dams), regularly spaced fields of mounds (natural mima mounds), rectangular flat tops (well and house pads), long linear ridges (terraces), small pit-and-mound pairs (tree throws).
- Output: ranked candidates with score, outline, evidence and the likely alternative explanation. Expect three or more false positives per real feature.

### Back end

- Vercel functions: `/api/coverage?bbox=` returns which elevation tiles and point clouds cover a box; `/api/proxy` forwards to an allow-list of services with edge caching.
- Storage for finds: undecided. Options are Neon Postgres, a Google Sheet plus Drive folder, or Supabase. Decide before the notebook phase.
- Privacy: whole site behind Vercel deployment protection; no public URLs for finds or snapshots; nothing is sent anywhere automatically.

### Later

- Hunt mode: draw an area such as a county; a server job runs the shared scan module tile by tile and writes a ranked review queue.
- Field mode: offline areas, GPS, directions to a marker.

## Visual design

- Color: Gunmetal by default (background #0B0F14, panels #0E131A at 90%, text #E6ECF3, accent #D9E8FF). A Settings switcher also offers Night ops (graphite, glacier #8FE7F2), Olive drab (field olive, bone #ECE6D2) and Basalt (warm stone, ultraviolet #B7A9FF).
- Panels: chamfered, smoked, no blur, no rounded corners, no bevel. 9 px corner cut on cards and buttons, 5 px on chips and tags. Cards carry an accent corner bracket.
- Accent: solid fill, used only for the one primary action on a screen (Scan, Save, Export), the selected candidate, the active layer and new finds. Everything else is a hairline outline.
- Type: Geist for words, Geist Mono for every number, coordinate and small caps label.
- Map: gray hillshade tinted to the theme. Candidates are corner-bracket reticles with short tags such as `C-01 · 82`.
- Candidate card: floats inset from the screen edges. Collapsed, a single bar with the count in view and the top score. Expanded, a sideways swipe carousel with the next card peeking in, Save and 3D on the card.
- Motion: sheets slide, a sweep line during scans, a slow pulse only on a newly found candidate.

## Screens

| # | Screen | What it holds |
| --- | --- | --- |
| 1 | Map (home) | Search bar, layer chips, button stack, Scan button, candidate bar and card carousel |
| 2 | Search | Coordinates, Oklahoma section-township-range, places, recent spots |
| 3 | Layers sheet | Terrain view (hillshade, relief at three scales, slope, sky view), sun angle, height exaggeration, context layers with source and year |
| 4 | No coverage | Lidar coverage outline and a nearest-coverage button |
| 5 | Scanning | Sweep line, step readout, progress, cancel |
| 6 | Candidate detail | Four sun-angle tiles, cross-section, measurements, evidence bars, could-also-be, Save, 3D, Maps, Dismiss |
| 7 | 3D view | Point cloud around the spot, color by height, class or intensity, exaggeration, slice |
| 8 | Notebook | List or map of finds, filters by status, terrain thumbnails, confidence squares |
| 9 | Find record | Notes, photos, confidence 1 to 5, status: new, reviewed, dismissed, sent |
| 10 | Export | OAS report PDF, KML, GeoJSON, CSV, privacy warning before anything leaves the phone |
| 11 | First launch | What KLIDAR does, legal ground rules, one-time acknowledgement |
| 12 | Settings | Color scheme, units, coordinate format, scan sensitivity, data sources, cache, laws and reporting, about |

There is no tab bar. The map is always home; a menu button opens the Notebook and Settings.

## Legal and privacy

- Oklahoma's Burial Desecration Law (21 O.S. 1168.0 to 1168.6) protects unmarked graves on private and state land. The Antiquities Law (53 O.S. 361) requires a State Archaeologist permit for work on state land. ARPA covers federal and tribal land.
- Site locations are restricted. Reports go to the Oklahoma Archeological Survey at OU in Norman, (405) 325-7211.
- In the app: a one-time legal acknowledgement on first launch, a warning before any export, no share links, and manual sending only.

## Build phases

0. Live tests: CORS with range requests on every endpoint, S1M coverage over Tulsa, Osage and Le Flore counties, the Native Land territories endpoint, and the new NAIP host.
1. Map and terrain: Vercel project, MapLibre map, terrain layers through the proxy, the Gunmetal chamfered UI shell with the card and layers sheet.
2. Scan: elevation fetch, the scan engine, reticles, candidate cards and detail.
3. Notebook: choose storage, save finds, status and notes, exports and the OAS report.
4. Context layers: water, historic topo, NAIP, soils.
5. 3D point clouds.
6. Canada.
7. Later: hunt mode, then field mode.

## Decided by Colin

- Personal tool, just for him for now; at-home research first, field use later.
- Browse and scan what is on screen first; area hunts later.
- Approach A. Name KLIDAR, repo KLINEKRAFT/KLIDAR.
- Gunmetal default with a color switcher in Settings; chamfered panels; solid accent; Geist with Geist Mono.
- Floating card that collapses to a bar and swipes between candidates.
- The 12 screens above.
- Storage for finds decided later.

## Builder's calls (Claude's, open to change)

- MapLibre GL JS, Vite, Vercel functions in Node.
- Vercel deployment protection instead of building sign-in.
- S1M COGs as the primary elevation source; the ImageServer for quick imagery and gaps.
- Port the v0.7 scan logic rather than start over; kernel sizes tuned during build.
- Sky view added as a terrain view; the four sun-angle tiles on candidate detail.

## Open items

- Storage choice, before phase 3.
- Phase 0 test results may move sources between direct and proxied.
- Whether Native Land still serves territories.

## Sources

- USGS S1M product: https://www.sciencebase.gov/catalog/item/67af83c1d34e5020fb91f170
- 3DEP Elevation ImageServer: https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer
- NRCan STAC DEM mosaics: https://nrcan.github.io/CanElevation/stac-dem-mosaics/
- Native Land API docs: https://api-docs.native-land.ca/full-geojsons
- Oklahoma Archeological Survey reporting: https://www.ou.edu/cas/oklahoma-archeological-survey/found-an-artifact
- WebKit storage policy: https://webkit.org/blog/14403/updates-to-storage-policy/
