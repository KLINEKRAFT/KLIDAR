# KLIDAR Notebook: Design

Date: 2026-12-11. Phase 3 of `2026-12-11-klidar-design.md`.

## Intent

Colin keeps a running list of finds and compares it against new scans. The notebook is where a promising candidate goes, where it is judged over time, and where it is captured in snapshots. It is not, in this phase, a reporting or field tool.

## Goals

- Save a candidate in one tap, privately, in Colin's Supabase.
- Notes, status and his own confidence on each find.
- New scans recognise saved finds instead of showing them as new, and record each re-sighting with its score.
- Snapshots: capture what is on screen around a find and keep the pictures with it.
- Export the list with its snapshots.

## Non-goals (this phase)

- Oklahoma Archeological Survey report, field mode, GPS, phone camera photos.
- Sharing. Nothing leaves the phone except files Colin exports himself.

## Anti-goals

- No public links to finds or snapshots. Snapshot files are private and served only to his login through short-lived signed URLs.
- Never present a find as a confirmed site.

## Approaches considered

**A. Supabase tables plus a private Storage bucket (chosen).** Same login and row-level security as known sites; snapshots as compressed images in a private bucket, one folder per user. Works across phone and computer.

**B. Everything on the phone (IndexedDB).** No setup, but iOS can clear it, a home-screen app has separate storage from Safari, and nothing syncs. Ruled out.

**C. Snapshots stored inside table rows.** Simpler setup, but rows get heavy and slow to list. Ruled out.

## Design

### Data (one SQL migration Colin runs)

- `finds`: id, owner, number (N-01, N-02, per owner), lat, lng, outline, score, height_m, diameter_m, evidence, alt, status (`new`, `promising`, `unsure`, `ruled_out`), confidence (1 to 5, optional), notes, first_seen, last_seen, last_scan_missing (bool), created and updated times.
- `find_sightings`: id, owner, find_id, seen_at, score, height_m, diameter_m, engine_version.
- `find_snapshots`: id, owner, find_id, path (in the bucket), view (hillshade, relief scale, slope), width, height, taken_at, caption.
- Storage bucket `find-snapshots`, private; policies allow each user only `<their user id>/...`.
- Row-level security on all three tables: owner only.

### Saving and comparing

- Save on a candidate card creates a find and its first sighting. The card then shows "Saved · N-07".
- After every scan, each candidate within its own radius of a saved find is matched to it: the card shows "Saved · N-07", a sighting is added with today's score, and last_seen updates. No duplicate find is created.
- Saved finds inside the scanned window that no candidate matched get `last_scan_missing = true` and show "Not found in latest scan". They are never deleted automatically.
- The engine version (score weights and thresholds) is stored with each sighting, so changes in scores can be read against tuning changes.

### Snapshots

- A Snapshot button on a find (and on a saved candidate card) captures the map as it is on screen: terrain, the find's outline and reticle, a scale bar, and a stamp with the find number, coordinates, terrain view and date.
- Taken at the phone's full resolution, saved as JPEG around 0.85 quality, uploaded to the private bucket. Several per find, in any terrain view, so the same spot can be captured in hillshade, each relief scale and slope.
- Shown as a strip on the find; tap to view full screen (the existing image viewer).
- Map tiles come from the USGS ImageServer with open CORS, so the canvas can be read; the map is created with drawing-buffer preservation for capture.

### Screens

- Notebook (from the menu): list of finds, sort by score or newest, filter by status; each row shows number, score, status, confidence, last seen, first snapshot thumbnail, and the "not found in latest scan" flag. Tap to open the find.
- Find record (bottom sheet): number, score history (small line of sightings), measurements, evidence, look-alike, status, confidence, notes, snapshots, Snapshot, Fly to, Delete (with confirmation).
- Map layer: saved finds as their own marker (filled accent square), toggled in Layers.

### Exports

- From the Notebook: KMZ (Google Earth, with snapshots inside each placemark), and a ZIP holding CSV, GeoJSON and the snapshot images.
- A privacy warning before every export; files are only downloaded or handed to the phone's share sheet by Colin.

### Errors and offline

- Signed out or Supabase unreachable: Save and Snapshot say so plainly; scans still work.
- Snapshot upload failure keeps the picture on screen with a Retry.

## Calls I made (check these)

- Statuses New, Promising, Unsure, Ruled out (instead of the original design's "sent", since reporting is out of scope).
- Find numbers N-01 onward, separate from a scan's C-01 candidate numbers, which change every scan.
- Matching radius: the find's own radius, at least 15 m.
- Snapshots as JPEG at screen resolution; no editing or drawing on them in this phase.

## Left to the builder

- Exact snapshot stamp layout, thumbnail size, KMZ styling.
- Zip library choice (small, browser-side).

## Setup Colin does

- Run one new SQL file in the Supabase SQL editor (tables, bucket, policies).
