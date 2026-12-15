# Open your own point cloud (design)

Status: approved by Colin on 2026-12-15 (short design). Milestone 1 of 2.

## Intent

Colin gets drone lidar from his own flights or from a service, or downloads a public set. He wants to open it in KLIDAR beside the 3DEP views, to check a flagged spot against real drone data and compare it with the 1 m views.

The 3D point-cloud page already shows 3DEP points around a spot (150 m box, up to 600,000 points). The change gives that page a second source: a file he picks.

## Goals

- Open a COPC file (`.copc.laz`) from the phone or a desktop and see it in the existing 3D page: same box, same cap, same colours, slice and exploded tools.
- Read only the part of the file that touches the box, by byte ranges. A 2 GB file must not be loaded whole.
- Read the coordinate system from the file header. Handle UTM and Oklahoma State Plane, in metres or feet.
- Show where the file is: a dashed outline on the map and a "Fly to file" button. The 3D button at a spot inside the outline uses the file.
- Show a density line in the 3D page: points per m2 and the share classed as ground, so thin ground under trees is obvious.

## Non-goals

- Loading a drone DEM or GeoTIFF into the 1 m terrain views or the scan engine. Separate piece of work.
- Plain LAS or LAZ files (not COPC). Milestone 2, in its own PR: they have no spatial index, so they are read from start to finish and are slow when large.
- Saving the file, or the pick, between visits. Uploading to Supabase. A saved list of files.
- Any change to scan scoring or to the 3DEP path.

## Anti-goals

- Anything that sends the file, its outline or its position anywhere. The file is read in place with `File.slice`.
- A guessed position. A file whose coordinate system is not understood is refused with a plain message.

## Constraints

- Privacy (CLAUDE.md rule 1): nothing uploaded, nothing stored, no public URL. Real data is never committed; tests use a small synthetic COPC file built in the test.
- Heavy work runs in the existing point-cloud Web Worker, never on the main thread.
- Services never throw: results are `{ data } | { error }`.
- Tests first; suite green and `tsc` clean before each commit; check UI in a 390 x 844 viewport at 2x.
- No emojis. Commits authored as Colin Kline with the Claude trailer.

## Approaches

1. **Read the picked file in place (chosen).** `File.slice` gives range reads with no upload and no server. Cost: the pick is forgotten when the app closes (iPhone Safari), so it is re-picked each visit.
2. **Upload to a private Supabase bucket and read by signed URL.** Follows Colin across devices, but depends on the plan's file-size limit (unchecked, 2 GB is likely over it), costs storage, and puts a location-bearing file on a server.
3. **Convert the file on a server into 3DEP-style tiles.** Fast to view, but needs a conversion job per file, storage and a pipeline. Far more than the need.

Chosen: 1. Colin did not say where his files will live, so this is my default (phone or desktop picker); the design does not block adding approach 2 later.

## How it works

- **Reader (`src/pointcloud/copc.ts`):** parse the LAS 1.4 public header and the COPC info VLR, then walk the COPC hierarchy pages, taking only nodes whose bounds touch the box. Each node is a LAZ chunk decoded with laz-perf. Points are thinned by the same `keepEvery` rule as the EPT reader and returned as the existing `PointSet`.
- **Byte source:** an interface `read(start, end) -> Uint8Array`, with a `File.slice` implementation for the app and an in-memory one for tests.
- **Coordinate system (`src/pointcloud/crs.ts`):** read the WKT VLR, find an EPSG code or UTM zone, build a proj4 definition (UTM; Oklahoma North and South State Plane, metre and US-foot). The unit scales the coordinates to metres. Vertical datum is not converted; the view uses relative height.
- **State:** `ownCloud: { name, bounds (lng/lat), points, densityPerM2, groundShare } | null` in memory only; the `File` object lives outside the store.
- **UI:** a "My file" choice and a "Choose a file" button on the 3D page; a dashed outline layer plus "Fly to file" on the map; an info line with density and ground share.
- **Errors:** wrong format ("This is not a COPC file; milestone 2 adds plain LAS and LAZ"), unknown coordinate system, file does not cover this spot, read failed.

## Left to the builder

File names and module split beyond the above; exact text of messages; the thin threshold; the style of the outline.

## Checks

- Unit tests for header and VLR parsing, hierarchy walk, box selection, CRS handling (UTM zones 14 and 15, Oklahoma North in feet) and the density line, all on a synthetic COPC file.
- A by-hand check in a desktop browser against the Quirigua file (CC BY 4.0, OpenTopography), not committed.
