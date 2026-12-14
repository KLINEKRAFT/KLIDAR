# Bulk Survey Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the Mac connector read one JSON file of up to 1,000 areas, queue each as a scan job, and give one combined ranked list.

**Architecture:** A pure parser turns the file into rings. The existing `JobManager` learns to scan a ring instead of only a box. A `SurveyManager` keeps `survey.json` and feeds areas to the job manager two at a time. Five new MCP tools sit on top.

**Tech Stack:** TypeScript, Node fs, zod, Vitest (node environment). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-14-bulk-survey-import-design.md`

## Global Constraints

- The file and its contents never leave the Mac: no network call carries them, nothing is logged to stderr beyond counts.
- Every answer calls results "possibilities"; nothing suggests visiting or digging.
- No new dependencies. No change under `src/` except none expected; no Supabase change.
- Limits: 1,000 areas, 5,000 tiles, 20 MB file, radius 50 to 20,000 m (default 500), 3,000 km2 per area, two areas at a time.
- No emojis. Suite green and `tsc` clean before each commit.

## Review Focus

- A file that is not JSON, or JSON of the wrong shape: one clear error, no crash (Task 1).
- GeoJSON coordinates given as `[lat, lng]` by mistake, landing outside the world: rejected per area with a reason (Task 1).
- An outline that is closed (first point repeated) or has duplicate points: accepted (Task 1).
- Claude Desktop quits mid-survey: on restart the survey carries on and no area is scanned twice (Task 3).
- One area whose every tile fails: the survey still finishes and reports it as failed (Task 3).

---

### Task 1: Parse the survey file

**Files:** Create `mcp/surveyFile.ts`; Test `tests/mcp/surveyFile.test.ts`

**Interfaces:**
- Produces: `interface SurveyArea { name: string; ring: Ring; box: Area; tiles: number }`,
  `interface Rejected { index: number; name: string; reason: string }`,
  `interface ParsedSurvey { name?: string; minScore?: number; areas: SurveyArea[]; rejected: Rejected[]; tiles: number }`,
  `parseSurvey(text: string): { data: ParsedSurvey } | { error: string }`,
  constants `MAX_AREAS = 1000`, `MAX_SURVEY_TILES = 5000`, `DEFAULT_RADIUS_M = 500`, `MIN_RADIUS_M = 50`, `MAX_RADIUS_M = 20000`.

- [ ] Tests: object layout, bare array, GeoJSON FeatureCollection (Polygon and Point with `radius_m`); circle becomes a 24-point ring whose box spans about twice the radius; unnamed areas become "Area N" (N is the 1-based position); repeated names get " 2", " 3"; rejected areas carry index, name and reason for: no shape, two shapes, non-finite numbers, outside the world, over 3,000 km2, outline under three points, radius out of range; not JSON gives `{ error }`; more than 1,000 areas gives `{ error }`; more than 5,000 tiles gives `{ error }`; closed outline accepted.
- [ ] Run, see them fail.
- [ ] Implement. Tiles per area come from `huntTiles(ring).length`; area from `areaKm2(ring)`.
- [ ] Run, pass. Commit.

### Task 2: Jobs that scan a ring

**Files:** Modify `mcp/jobs.ts`; Test `tests/mcp/jobs.test.ts`

**Interfaces:**
- Produces: `Job.ring?: Ring`, `Job.noLidar?: number` (count of tiles answered `no-tiles`), `JobManager.start(area, { name?, minScore?, ring? })`, `JobManager.onStop(fn: (id: string) => void): void` called each time a job stops running (done or cancelled).

- [ ] Tests: a job started with a triangle ring scans only tiles that `huntTiles(ring)` returns and keeps only candidates inside the ring; `noLidar` counts tiles whose runner returned `no-tiles`; `onStop` fires once when the job finishes; existing box jobs behave as before.
- [ ] Run, fail. Implement (`tilesOf(job)` = `huntTiles(job.ring ?? ringOf(job.area))`). Run, pass. Commit.

### Task 3: Survey manager

**Files:** Create `mcp/surveys.ts`; Test `tests/mcp/surveys.test.ts`

**Interfaces:**
- Consumes: Task 1 `ParsedSurvey`, Task 2 `JobManager`.
- Produces:
  `interface SurveyAreaState { name: string; ring: Ring; box: Area; tiles: number; jobId?: string }`,
  `interface Survey { id: string; name: string; created: string; minScore: number; state: 'running' | 'done' | 'cancelled'; areas: SurveyAreaState[] }`,
  `interface SurveyCounts { areas: number; done: number; running: number; waiting: number; failed: number; noLidar: number; tilesRead: number; tiles: number; candidates: number }`,
  `interface SurveyCandidate extends JobCandidate { area: string; jobId: string; overall: number }`,
  `class SurveyManager { constructor(dir: string, jobs: JobManager, opts?: { areasAtOnce?: number }); start(p: ParsedSurvey, o?: { name?: string; minScore?: number }): Survey; get(id): Survey | undefined; list(): Survey[]; counts(id): SurveyCounts; candidates(id): SurveyCandidate[]; cancel(id): boolean; resume(id): boolean; resumeInterrupted(): string[]; idle(id): Promise<void>; folder(id): string }`,
  `AREAS_AT_ONCE = 2`. Surveys live in `<dir>/surveys/<id>/survey.json`.
- An area counts as failed when its job has failed tiles; as no lidar when `noLidar === tiles`.

- [ ] Tests: five areas with `areasAtOnce: 2` never have more than two jobs running and all finish; combined candidates are sorted by score with `overall` from 1 and carry area name, job id and in-job rank; a new manager over the same folder resumes a running survey without rescanning finished areas (runner call count); an area whose tiles all fail is counted failed and the survey still reaches `done`; cancel stops new areas starting; resume carries on.
- [ ] Run, fail. Implement. Run, pass. Commit.

### Task 4: Tools, wiring, docs

**Files:** Modify `mcp/tools.ts`, `mcp/server.ts`, `docs/mcp.md`, `docs/ROADMAP.md`; Test `tests/mcp/surveyTools.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 3. `createTools(jobs, deps, surveys?)`; `ToolDeps.readFile?(path: string): Promise<string>` (default: Node fs with the 20 MB cap and `.json`/`.geojson` check, `~` expanded).
- Produces tools `import_survey`, `survey_status`, `survey_candidates`, `cancel_survey`, `resume_survey` as in the spec. `survey_candidates` writes `survey.md` in the survey folder.

- [ ] Tests: preview reports accepted, rejected with reasons, tiles and minutes, and starts nothing; `start: true` returns a survey id and the survey runs; unreadable file and wrong extension give an error answer; status with no id lists surveys; status with an id shows the counts; candidates lists area names and writes `survey.md`; answers say "possibilities".
- [ ] Run, fail. Implement. Run, pass.
- [ ] Docs: tools table and file format in `docs/mcp.md`; roadmap entry moved from "Next" to built.
- [ ] `npm test`, `npx tsc --noEmit -p .`, `npm run build`, `npm run mcp:build`. Commit.
