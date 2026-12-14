# Bulk survey import: design

Approved by Colin on 2026-12-14 ("that sounds right, run with it").

## Intent

Colin wants to hand KLIDAR one JSON file listing hundreds of areas and have each one scanned without drawing them by hand, then review one combined ranked list. Every result is a possibility only, never a confirmed site.

## Goals

- One file in, hundreds of areas queued, scanned unattended on the Mac.
- Check the whole file and show the cost before anything starts.
- Survive a restart of Claude Desktop and carry on.
- One combined ranked list across all areas, each possibility tagged with its area.

## Non-goals

- No change to the phone app or to the Supabase tables in this version.
- No new lidar source, no new scoring.
- No check for 1 m lidar coverage before the scan starts (that would be hundreds of lookups); areas with no lidar are reported once scanned.

## Anti-goals

- The file, or anything read from it, leaving the Mac. It is never uploaded, committed or logged.
- Starting hundreds of scans at once and stalling the Mac or the lidar service.
- Wording that treats a result as a known site, or that suggests visiting or digging.

## Constraints

- Privacy rule 1: locations stay on the Mac, in the reports folder.
- The scan module stays shared: areas are scanned by the same job manager and tile runner as `scan_area`.
- No new dependencies.

## Approaches considered

1. **Mac connector, a survey as a list of ordinary scan jobs (chosen).** Each area becomes one job in the existing job manager; a small survey manager feeds them a few at a time and keeps `survey.json`. Reuses reports, candidate sheets and resume as they are. Hundreds of areas take hours.
2. **Phone hunts.** Create one hunt per area in Supabase. The daily server run covers about 30 tiles a day, so hundreds of areas would take weeks, and it would need new tables and a file picker in the app.
3. **One giant job covering everything.** Simple queue, but areas far apart would produce one unusable overview and no per-area report.

## Design

### File

Read from a path on the Mac (`.json` or `.geojson`, at most 20 MB). Three accepted layouts:

- an object `{ "name"?, "min_score"?, "areas": [...] }`;
- a bare array of areas;
- a GeoJSON `FeatureCollection` (Polygon features, or Point features with `properties.radius_m`; the name comes from `properties.name`).

Each area has an optional `name` and exactly one of:

- `lat`, `lng` and optional `radius_m` (default 500, from 50 to 20,000): a circle;
- `west`, `south`, `east`, `north`: a box;
- `outline`: a list of at least three `[lng, lat]` points.

### Checks

- Up to 1,000 areas and 5,000 tiles in one survey.
- Each area is checked on its own: finite numbers, inside the world, at most 3,000 km2, at least one tile. A bad area is rejected with its position in the file, its name and the reason; the rest still go ahead.
- Unnamed areas are called "Area N". Repeated names get a number added.

### Tools (Claude Desktop)

- `import_survey { path, name?, min_score?, start? }`: without `start`, a preview only: areas accepted, areas rejected with reasons, tiles, estimated time. With `start: true`, creates the survey and begins.
- `survey_status { survey_id? }`: without an id, lists surveys. With one: areas done, running, waiting, failed, with no lidar; tiles read; possibilities so far.
- `survey_candidates { survey_id, limit?, min_score? }`: the combined ranked list, each line with area name, job id and rank inside that job, so `candidate_views` and `write_report` work on it. Also saves `survey.md` in the survey folder.
- `cancel_survey { survey_id }` and `resume_survey { survey_id }`.

### Running

- A survey lives in `<reports>/surveys/<id>/survey.json`: name, created, minimum score, and per area its name, ring, box and job id once started.
- At most two areas run at a time; each is an ordinary job, so tiles inside it use the existing worker pool.
- An area's job keeps its outline: only tiles touching the outline are scanned and only possibilities inside it are kept.
- When an area's job stops, the next waiting area starts. On startup, running surveys carry on.
- Cancel stops the running jobs and starts no more. Resume carries on with unfinished and failed areas.

### Left to the builder

File and function names, exact wording of tool answers (kept to "possibilities"), test fakes.
