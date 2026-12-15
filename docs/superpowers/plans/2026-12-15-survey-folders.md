# Survey Folders Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A survey's area scans live inside that survey's folder (`surveys/<survey-id>/areas/<job-id>/`), and the scans already on Colin's Mac move there by themselves.

**Architecture:** `JobManager` stops assuming a job folder sits at the top of the reports folder. It remembers, in memory, the folder each job was loaded from or created in, and `folder(id)` answers from that. `SurveyManager` creates area scans inside the survey folder, archives a survey with one folder move, and runs a rename-only migration at every connector start.

**Tech Stack:** TypeScript 5.9, Node 20 (`node:fs`, `node:path`), Vitest 3. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-15-survey-folders-design.md`.

## Global Constraints

- Mac connector only (`mcp/`, `tests/mcp/`, `docs/`). No change to the phone app, Supabase, Vercel or the scan engine.
- Job ids, survey ids, tool names and tool inputs do not change.
- Lone scans stay at `<reports>/<id>/` and `<reports>/Archive/<id>/`.
- The migration only renames folders. It never deletes, copies or overwrites, and it skips a destination that already exists.
- Nothing that is being scanned is moved.
- Folders and files the connector does not own are left alone: anything without a `job.json` or `survey.json` is skipped, as today.
- `KLIDAR_REPORTS_DIR` still chooses the reports folder.
- stdout is the MCP channel: log only with `console.error`.
- Fixtures use made-up ground only. No real scan names, coordinates or site data in tests, docs, commits or the PR. The repo is public.
- No emojis.
- Tests first. `npm test` and `npx tsc --noEmit` clean before each commit.
- Commits: `git commit --author="Colin Kline <colin.ikline@gmail.com>" -m "<msg>" -m "Co-Authored-By: Claude <noreply@anthropic.com>"`.
- Branch `claude/survey-folders` already holds this plan and the spec. It was cut from `main` before the scan report branch (`claude/admiring-lovelace-k3jpvf`, PR 67) merged and holds docs only. Before Task 1, rebase it on `main` once PR 67 has merged. If Colin wants it sooner, rebase it on that branch instead and say so in the PR. One PR. Merge only when Colin says so.
- Once the migration has run on a reports folder, a connector build from before this change must not be run against it: it would not find the area scans, and resuming a survey there would scan its areas again. Say this in the PR, and rebase any open connector branch on `main` after this merges.

## Review Focus

1. **An older connector build is run against the folder after the migration** (Colin checks out another branch to test it) and leaves new area scans at the top level. The next start of the new build moves those too, because the migration runs at every start and keeps no "already done" flag. Test: Task 3.
2. **The same job id lies in two places**, for example a flat copy restored from a backup beside the copy inside the survey. The copy inside the survey is used, the other is left untouched and named on stderr, and nothing is deleted. Test: Task 1.
3. **A folder cannot be moved** during the migration (the destination exists, or macOS refuses). That scan keeps working from where it is, the rest still move, and the skip is reported. Test: Task 3.
4. **Stray files where folders are expected**: `.DS_Store` in the reports folder, in `surveys/` or in an `areas/` folder, or a zip Colin dropped into a survey. Loading does not throw, and the stray file travels with the survey when it is archived. Test: Task 1.
5. **A survey stopped before every area started**, so some areas have no scan and the `areas` folder may not exist. It archives and comes back, and resuming it starts the remaining areas inside the survey folder. Test: Task 2.

---

### Task 1: JobManager knows where each job lives

**Files:**
- Modify: `mcp/jobs.ts`
- Test: `tests/mcp/jobs.test.ts` (add `describe('job homes')`)

**Interfaces:**
- Produces:
  - `export const SURVEYS_DIR = 'surveys'` and `export const AREAS_DIR = 'areas'`, beside `ARCHIVE_DIR`.
  - `JobManager.start(area, opts: { name?: string; minScore?: number; ring?: Ring; home?: string })`. `home` is the absolute folder the job folder is made in; default `this.dir`.
  - `JobManager.folder(id: string): string`: `join(<home of id>, id)`.
  - `JobManager.active(id: string): boolean`: true while the scan is being worked on (it is in `running`).
  - `JobManager.rehome(id: string, home: string, archived: boolean): Result<true>`: move a stopped job's folder to `join(home, id)`, then record the new home and the archived state and save `job.json`. When the folder already lies there it only records and saves. Errors, in this order: `No job <id>.`; `That scan is still running; stop it first.` (when `active`); `A folder is already there: <dest>`; `The folder could not be moved: <message>`.
  - `JobManager.relocated(id: string, home: string, archived: boolean): void`: record that the folder now lies at `join(home, id)` because its parent was moved. Moves nothing; updates the archived state and saves `job.json`.
- Rules:
  - A private `Map<string, string>` holds each job's home. It is filled on load and on `start`; nothing about it is written to `job.json`.
  - On start, jobs are loaded from, in this order: every `<dir>/surveys/*/areas`, every `<dir>/Archive/surveys/*/areas`, `<dir>`, `<dir>/Archive`. A job is archived when its home is under `<dir>/Archive`. An id already loaded is not loaded again; the second place is named with `console.error` and left as it is.
  - Anything that is not a folder holding `job.json` is skipped without throwing, at every level.
  - A job folder under `surveys/<x>/areas` loads even when `surveys/<x>/survey.json` is missing or damaged.
  - `archive(id)` and `unarchive(id)` move lone scans only. For a job whose home is neither `<dir>` nor `<dir>/Archive` they return `{ error: 'That scan is one area of a survey; archive the survey instead.' }` (unarchive: `...; bring the survey back instead.`).
  - No path to a job folder is built with `join(this.dir, id)` outside `folder()` and the lone archive and unarchive moves. The new-id check in `start` treats an id as taken when a job has it or a folder of that name exists in `<dir>`, `<dir>/Archive` or `home`.

- [ ] **Step 1: Write the failing tests** (reuse `AREA`, `fakeRunner`, `dir` from the top of the file)
  - `makes a job in the home it is given`: `home = join(d, 'surveys', 's1', 'areas')`; start with `{ name: 'In survey', home }`; after `idle`, `existsSync(join(home, id, 'job.json'))` is true, `existsSync(join(d, id))` is false, `jobs.folder(id)` equals `join(home, id)`, and `existsSync(join(home, id, 'candidates.json'))` is true.
  - `finds a job in a survey's areas folder after a restart`: a second `JobManager(d, ...)` has `get(id)`, 9 candidates, `archived` undefined, and the same `folder(id)`.
  - `reads a job under Archive/surveys as archived`: `renameSync(join(d, 'surveys', 's1'), join(d, 'Archive', 'surveys', 's1'))` (make the parent first), then a new manager gives `get(id)!.archived === true`, `folder(id) === join(d, 'Archive', 'surveys', 's1', 'areas', id)` and `resumeInterrupted()` equal to `[]`.
  - `two scans of the same name in different homes get different ids`: start `{ name: 'Same', home }` then `{ name: 'Same' }`; the ids differ.
  - `rehome moves a stopped job`: a finished lone job, `rehome(id, home, false)` gives `{ data: true }`; the folder is at `join(home, id)` and gone from `join(d, id)`; a new manager finds it with 9 candidates.
  - `rehome refuses a running job and an occupied destination`: with a held runner, `rehome` returns an error matching `/still running/`; after it finishes, make `join(home, id)` by hand and `rehome` returns an error matching `/already there/`, with the job still readable from `join(d, id)`.
  - `relocated records a folder that moved with its parent`: job made in `home`; `renameSync` the `s1` folder to `join(d, 'Archive', 'surveys', 's1')`; `relocated(id, join(d, 'Archive', 'surveys', 's1', 'areas'), true)`; `folder(id)` is the new place, `get(id)!.archived` is true, and `job.json` there holds `"archived": true`.
  - `archive and unarchive refuse a job that lives in a survey`: both return an error matching `/one area of a survey/` and the folder has not moved.
  - `uses the copy inside the survey when an id lies in two places` (Review Focus 2): job made in `home`; copy its folder to `join(d, id)` with `cpSync(..., { recursive: true })`; a new manager's `folder(id)` is the survey copy, and both folders still exist.
  - `skips stray files` (Review Focus 4): write `.DS_Store` files at `join(d, '.DS_Store')`, `join(d, 'surveys', '.DS_Store')`, `join(d, 'surveys', 's1', 'notes.zip')` and `join(home, '.DS_Store')`; a new manager constructs without throwing and still finds the job.
  - `loads an area folder whose survey.json is missing`: the job made in `home` (no `survey.json` exists in this test) is in `list()`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/jobs.test.ts`. Expected: FAIL, `home` is ignored and `rehome is not a function`.
- [ ] **Step 3: Implement** in `mcp/jobs.ts` per the Interfaces and Rules. `load(root, archived)` stays the one-folder reader and is called for each home.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `npx tsc --noEmit`. Expected: PASS, with the existing archive, restore and remove cases unchanged.
- [ ] **Step 5:** Commit: "Let a scan job live in any folder inside the reports folder".

### Task 2: Surveys keep their area scans inside

**Files:**
- Modify: `mcp/surveys.ts`, `mcp/surveyTools.ts`
- Test: `tests/mcp/surveys.test.ts`, `tests/mcp/surveyTools.test.ts`

**Interfaces:**
- Consumes: `AREAS_DIR`, `SURVEYS_DIR`, `start(..., { home })`, `folder`, `rehome`, `relocated`, `active` (Task 1).
- Produces:
  - `SurveyManager.areasDir(id: string): string`: `join(this.folder(id), AREAS_DIR)`.
- Rules:
  - `pump` starts each area with `home: this.areasDir(s.id)`.
  - `move(s, to)` (archive and unarchive): remember the old areas folder; rename the survey folder once; on failure change nothing and return the existing error. Then for each area job: when its folder was inside the old areas folder, `jobs.relocated(jobId, this.areasDir(s.id), to)`; otherwise `jobs.rehome(jobId, this.areasDir(s.id), to)`, so a scan left outside is brought in. A `rehome` error stops the loop and is returned, as the per-area error is today.
  - `remove` keeps its present order (each area through `jobs.remove`, then the survey folder).
  - `start_survey`'s answer in `mcp/surveyTools.ts` ends `Everything is saved in <survey folder>.` in place of `... and the job folders beside it.`

- [ ] **Step 1: Write the failing tests** (reuse `file`, `runner`, `dir`)
  - `makes each area scan inside the survey folder`: a 3-area survey; for every area `jobs.folder(a.jobId!)` equals `join(surveys.areasDir(s.id), a.jobId!)`, and `readdirSync(d)` equals `['surveys']`.
  - `archives a survey as one folder and reads it back after a restart`: after `archive`, `existsSync(join(d, 'surveys', s.id))` is false and every area's `job.json` exists under `join(d, 'Archive', 'surveys', s.id, 'areas')`; new managers give `surveys.get(s.id)!.archived === true`, every area job `archived === true`, and `surveys.candidates(s.id)` with 3 entries; `unarchive` puts everything back under `join(d, 'surveys', s.id)` and clears both flags.
  - `removes a survey and leaves nothing behind`: after `remove`, `existsSync(join(d, 'surveys', s.id))` is false and `jobs.list(true)` is empty.
  - `archives and resumes a survey stopped before every area started` (Review Focus 5): `areasAtOnce: 1`, 3 areas, a held runner; `cancel`, release, `idle`; `archive` then `unarchive` both give `{ data: true }`; `resume`, `idle`; state is `done`, 3 areas done, and every area's folder is under `surveys.areasDir(s.id)`.
  - Extend `archives, restores and removes a survey together with its area scans` only where it names the old paths.
  - In `surveyTools.test.ts`: the `start_survey` answer matches `/Everything is saved in .*surveys/` and does not contain `beside it`.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/surveys.test.ts tests/mcp/surveyTools.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `npx tsc --noEmit`. Expected: PASS, including `carries on after a restart without scanning finished areas again`.
- [ ] **Step 5:** Commit: "Keep a survey's area scans inside its folder".

### Task 3: Move the scans already on disk

**Files:**
- Modify: `mcp/surveys.ts`, `mcp/server.ts`
- Test: `tests/mcp/surveyMigration.test.ts` (create)

**Interfaces:**
- Consumes: `rehome`, `active`, `folder` (Task 1); `areasDir` (Task 2).
- Produces:
  - `SurveyManager.migrate(): { moved: number; skipped: { job: string; reason: string }[] }`. For every survey, live or archived, and every area with a `jobId` the job manager knows: when `jobs.folder(jobId)` is not `join(this.areasDir(s.id), jobId)` and the job is not `active`, call `jobs.rehome(jobId, this.areasDir(s.id), !!s.archived)`. Count the moves; collect each error as `{ job, reason }`. An active job is skipped with the reason `still running`.
- Rules:
  - In `mcp/server.ts`, call `surveys.migrate()` after the managers are made and before `jobs.resumeInterrupted()`. When anything moved or was skipped, log one line: `klidar: moved <n> area scans into their surveys` and, per skip, `klidar: left <job> where it is: <reason>`. Job ids only, no names.
  - It runs at every start and keeps no flag.

- [ ] **Step 1: Write the failing tests.** Fixture helper, since new surveys no longer make the old layout:

```ts
/** Put a survey's area scans back where older builds kept them, then reopen the folder. */
function flatten(d: string, surveys: SurveyManager, jobs: JobManager, id: string, to: string[] = []) {
  mkdirSync(join(d, ...to), { recursive: true });
  for (const a of surveys.get(id)!.areas) if (a.jobId) renameSync(jobs.folder(a.jobId), join(d, ...to, a.jobId));
  const again = new JobManager(d, runner(), { concurrency: 1, retries: 0 });
  return { jobs: again, surveys: new SurveyManager(d, again, { areasAtOnce: 1 }) };
}
```

  - `moves flat area scans into their survey`: 3-area survey, `flatten`; `migrate()` returns `{ moved: 3, skipped: [] }`; no area id is left in `readdirSync(d)`; every `jobs.folder(jobId)` is under `areasDir`; `surveys.candidates(id)` has 3 entries; new managers agree.
  - `moves an archived survey's scans inside Archive`: archive the survey, `flatten(..., ['Archive'])`; after `migrate()` every area folder is under `join(d, 'Archive', 'surveys', id, 'areas')` and every area job is archived.
  - `brings an area scan out of Archive when its survey is live`: live survey, `flatten(..., ['Archive'])`; after `migrate()` the folders are under `join(d, 'surveys', id, 'areas')` and no area job is archived.
  - `does nothing the second time`: a second `migrate()` returns `{ moved: 0, skipped: [] }`.
  - `leaves a scan where it is when the destination exists` (Review Focus 3): `flatten`, then make `join(areasDir, firstJobId)` by hand; `migrate()` returns `moved: 2` and one skip whose `job` is that id and whose reason matches `/already there/`; that job's candidates still read.
  - `leaves lone scans and other folders alone`: a lone finished job and a folder `join(d, 'survey-files')` holding `a.json`; after `migrate()` both are where they were.
  - `a survey interrupted mid-run carries on after the move`: held runner, 3 areas, `areasAtOnce: 1`; while the first is held, `flatten` (this stands in for a restart); `migrate()`, then `jobs.resumeInterrupted()` and `surveys.resumeInterrupted()`; after `idle` the survey is `done`, 3 areas done, every folder under `areasDir`.
  - `moves area scans an older build left at the top level later` (Review Focus 1): after one `migrate()`, `flatten` one more time; `migrate()` returns `moved: 3` again.
- [ ] **Step 2:** Run `npx vitest run tests/mcp/surveyMigration.test.ts`. Expected: FAIL, `migrate is not a function`.
- [ ] **Step 3: Implement** `migrate` and the call in `mcp/server.ts`.
- [ ] **Step 4:** Run `npx vitest run tests/mcp` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: "Move existing area scans into their surveys at start".

### Task 4: Reports, index, docs and the PR

**Files:**
- Modify: `docs/mcp.md`, `docs/ROADMAP.md`; `mcp/indexHtml.ts` only if a test below fails
- Test: `tests/mcp/library.test.ts`, the file that holds the `write_report` cases (`tests/mcp/tools.test.ts` on `main`, `tests/mcp/reportTools.test.ts` after the scan report branch), `tests/mcp/liveServer.test.ts`

- [ ] **Step 1: Write the tests** (some may pass at once; that is the point of this task)
  - `links an area scan's report inside its survey folder` (library): write `report.html` into `jobs.folder(areaJobId)`; `buildIndexHtml` contains `href="surveys/${survey}/areas/${areaJobId}/report.html"`; after `surveys.archive(survey)` it contains `href="Archive/surveys/${survey}/areas/${areaJobId}/report.html"`.
  - `write_report on an area scan writes into its folder inside the survey`: following the existing `write_report` case, with an area job id; `existsSync(join(jobs.folder(areaJobId), 'report.html'))` is true and the folder is under `surveys.areasDir(survey)`.
  - `serves a done tile of an area scan` (live server): following the existing done-tile case, with a survey target; the tile route answers PNG.
- [ ] **Step 2:** Run those three files. Fix any failure in the code that builds the path, never in the test.
- [ ] **Step 3:** Run `grep -rnE "join\((this\.|jobs\.)?dir, *(id|j\.id|job\.id|a\.jobId)" mcp --include=*.ts`. Expected: only the lone archive and unarchive moves and the new-id check in `mcp/jobs.ts`.
- [ ] **Step 4: Docs.**
  - `docs/mcp.md`, bulk surveys paragraph: replace "Each area becomes an ordinary scan job with its own folder" with "Each area becomes an ordinary scan job, kept inside the survey's folder at `surveys/<id>/areas/`", and keep the sentence that the job id from `survey_candidates` works with `candidate_views`, `write_report` and `open_report`.
  - `docs/mcp.md`, "Keeping the reports folder in order": add the layout from the spec's "After" block; add that scans from before this change move into their surveys the first time the updated connector starts, by rename only; add that a connector build from before this change must not be run against the folder afterwards.
  - `docs/ROADMAP.md`: a "Survey folders" entry in the style of "Bulk survey import", with the spec and plan paths.
- [ ] **Step 5:** Run `npm test`, `npx tsc --noEmit` and `npm run mcp:build`. Expected: all pass and `mcp/dist/server.mjs` builds.
- [ ] **Step 6:** Commit: "Document survey folders". Open the PR "Survey folders" with the spec link, the old-build warning from Global Constraints, and counts only. Do not merge.

### Task 5: Check it on the Mac (Colin, with Claude in the chat app)

Not for Claude Code. Do it when no scan is running.

- [ ] Before updating, ask Claude for the number of scans and surveys, live and archived (`list_jobs` with and without archived). Write the four numbers down.
- [ ] `cd ~/KLIDAR && git fetch && git checkout claude/survey-folders && npm ci && npm run mcp:build`, then restart Claude Desktop.
- [ ] Open `~/Documents/KLIDAR Reports` in Finder. Expected: the surveys' area scans are gone from the top level and sit inside `surveys/<survey>/areas/`; lone scans, `mound-list.csv`, `mound-list-work/` and `survey-files/` are where they were.
- [ ] Ask Claude for the same four numbers. Expected: identical.
- [ ] Ask Claude to open the index and open one area scan's report from it. Expected: it opens.
- [ ] Tell Claude whether to merge. After merging, stay on `main`; do not go back to an older connector branch without rebasing it first.
