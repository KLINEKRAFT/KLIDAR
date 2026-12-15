# 2025 lidar (USGS D25) as a 3D source: design

Date: 2026-12-15. Status: approved by Colin ("build it").

## Intent

Colin searches east Oklahoma and has no drone. The best public lidar there is the 2025 USGS project
OK_ArkansasCacheLCimarron_D25. Measured over the same 400 m box near Muskogee it has about 3.4x the
ground points of the older 2016 data the 3D view uses today (10.9 against 3.2 ground points per m2,
78% against 61% of 1 m cells with a ground return). Ground heights agree within about 20 cm, so it is
the same ground, sampled more densely. Subtle mounds are what denser ground points reveal.

## Goals

- A third Source in the 3D view, "2025 lidar", offered only where D25 covers the spot.
- Same view, colours, slice control and density line as the other sources.
- Public data only; nothing about Colin's finds or candidates leaves the device.

## Non-goals

- No change to the terrain views (relief, sky view, contours). USGS has not published a 1 m DEM for D25.
- Not statewide: D25 covers six blocks. Tulsa, OKC, Bartlesville, Stillwater, Enid, Ada and Idabel are
  outside it. Muskogee, the Spiro/Poteau area, Lawton and Woodward are inside.
- No drone data, no plain LAS/LAZ import (Colin has no drone).

## Anti-goals

- A surprise 25-100 MB download. The default source stays 3DEP; "2025 lidar" is an explicit tap.
- A general proxy. The old `/api/proxy` was removed as a security risk.

## Constraints

- Privacy (CLAUDE.md hard rule 1): nothing automatic, no candidate or find location is sent. The only
  thing the function sees is which 610 m tile is opened, about as coarse as the existing 3DEP lookup.
- USGS serves the tiles from rockyweb.usgs.gov with no CORS headers, so the browser cannot fetch them
  directly. A narrow Vercel function must relay them.
- Tiles are plain LAZ 1.4 (point format 6, 5.4M points, 17-24 MB), not spatially range-readable, so a
  view reads whole tiles. A 150 m box touches 1 to 4 tiles.
- Heavy work stays in the point-cloud worker. Services never throw.

## Approaches

A. Narrow streaming relay plus whole-tile reads in the worker (chosen). Smallest moving parts, no
   storage, no pre-processing. Costs bandwidth per view and decode time (about 4.5 s per tile on a desktop).
B. Convert tiles to COPC on our own storage. Faster views, but 78,730 tiles, storage cost, and Colin
   would own a data pipeline for a hobby tool. Rejected.
C. Fetch from the browser directly. Blocked: no CORS. Rejected.

## Design

Coverage. A one-off script reads the public `0_file_download_links.txt` tile lists for the six blocks and
writes a compact run-length coverage file (committed under `api/`, small). The file holds tile keys
only, never anything private. Tiles are 2000 ft squares in NAD83(2011) Oklahoma North ftUS (EPSG:6553,
blocks 1-4) or South ftUS (EPSG:6555, blocks 5-6); the tile key is floor(coordinate / 2000) * 2000.

Function, one narrow endpoint (changed from two while planning): the tile list is worked out on the phone
from the committed coverage table, so the server never learns the spot, only the 610 m tile.
- `GET /api/d25-tile?block&x&y` with the signed-in user's Supabase access token as a bearer. It streams
  the tile bytes from the one USGS host. Block must be 1-6 and the tile must be in the coverage table, so
  the function cannot be pointed elsewhere; redirects are refused. The sign-in gate is there because the
  production address is open and a 24 MB relay would otherwise be a free bandwidth tap. `cache-control:
  private, no-store`. The body is streamed, not buffered (avoids the non-streaming size limit).

Client. `datasetsAt` stays. `d25TilesFor(lat, lng, sizeM)` maps the box to covered tiles locally; the 3D page builds its Source
segment dynamically: 3DEP, plus "2025 lidar" when tiles come back, plus "My file" when a file is loaded.
Choosing 2025 loads the tiles (token passed to the worker) with progress ("Tile 2 of 3"). Switching source or leaving the page
cancels the read (the worker is terminated), which also closes the deferred COPC minor "stale read keeps running".

Worker read (`src/pointcloud/d25Read.ts`). Each tile is fetched, decoded with laz-perf `LASZip`, and
filtered to the 150 m box using the tile's own LASF_Projection WKT (record 2112) through the existing
`crsFromWkt` (this file's `unitM` of 0.3048006 applies to x, y and z, because the vertical unit is also
US feet). Positions and heights become metres. Tiles are processed one at a time to bound memory, retry
once, and the read fails if any tile still fails (a missing tile would give a silently wrong density). One stride, worked out from the first tile's density, thins every tile alike so the density cannot step at a tile edge; a final even pick holds the result to the
point limit. Stats are unthinned: density is in-box points per m2 of the box, ground share is class 2.

Result. `PointSet` with dataset `USGS_LPC_OK_ArkansasCacheLCimarron_D25`, year 2025, info line
`"{n} points · USGS D25 2025 · {density} points/m2 · {ground}% ground · 150 m box"`. Worker messages for
3DEP and own files are unchanged; D25 gets its own message kind.

## Verified before writing this

- laz-perf `LASZip` decodes a real D25 tile in Node: 5,438,547 points in 4.5 s, class counts identical to laspy.
- proj4 parses the tile's compound WKT and places tile (2749000, 283000) at lng -95.3694, lat 35.7484.
- Coverage by block (verified against the exact tile sets): block 3 Muskogee to Cherokee, block 4 east of
  it to the Arkansas line, block 6 Spiro/Poteau, block 5 Lawton, block 2 Woodward/Alva, block 1 north-west.

## Risks and how they are handled

- Vercel streaming, duration and bandwidth limits for 24 MB tiles are unverified on Colin's plan. The
  function sets `maxDuration` and the work is checked on the Vercel preview before it is called done.
- Phone memory and decode time for up to four tiles. Mitigated by one tile at a time and by dropping
  points outside the box immediately; if the preview check shows trouble, the fallback is a tile cap.
- The iOS file picker behaviour from the COPC work is unrelated and still untested.

## Left to the builder

File names, exact copy for progress and errors (no emojis, no notices), coverage file encoding, and the
`vercel.json` `functions` entry.
