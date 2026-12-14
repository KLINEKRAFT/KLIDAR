# Reports Library Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An index page, archive/restore/delete tools and a location-free review export for the Mac connector's reports folder.

**Architecture:** `JobManager` and `SurveyManager` learn an `archived` flag and an `Archive/` location. A new `mcp/libraryTools.ts` holds the five tools; `mcp/indexHtml.ts` builds the page; `mcp/review.ts` builds the export.

**Tech Stack:** TypeScript, Node fs, zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-reports-library-design.md`

## Global Constraints

- Nothing is uploaded; no coordinates in `index.html` or `review.json`.
- Wording: possibilities, never confirmed sites. No emojis.
- A running scan or survey is never moved or deleted.
- Tools never throw; they return an error result.

## Review Focus

- Archiving a scan that belongs to a survey on its own: refused, with the survey named.
- Restart after archiving: archived scans load from `Archive/`, are not resumed, and still open their report.
- `delete_scans` without `confirm`: nothing is removed.
- Evidence lines with a road or well name: the name is absent from `review.json`.
- `older_than_days` with a running survey older than the cut-off: left alone.

---

### Task 1: Archive, restore and remove in JobManager

**Files:** Modify `mcp/jobs.ts`; Test `tests/mcp/jobs.test.ts`.

**Produces:** `Job.archived?: true`; `folder(id)` returns `Archive/<id>` when archived; `list(includeArchived = false)`; `archive(id)`, `unarchive(id)`, `remove(id)`: `Result<true>`, each refusing a running job; the constructor also loads `Archive/`; `resumeInterrupted` skips archived.

- [ ] Tests: archive moves the folder and hides the job from `list()`; a new `JobManager` on the same folder still finds it with `list(true)` and its candidates; unarchive moves it back; remove deletes the folder; all three refuse a running job.
- [ ] Implement, run `npx vitest run tests/mcp/jobs.test.ts`, commit.

### Task 2: The same for SurveyManager

**Files:** Modify `mcp/surveys.ts`; Test `tests/mcp/surveys.test.ts`.

**Produces:** `Survey.archived?: true`; `list(includeArchived = false)`; `archive(id)`, `unarchive(id)`, `remove(id)`: `Result<true>` acting on the survey folder and every area job; `owner(jobId): Survey | undefined`.

- [ ] Tests: archiving a finished survey archives its jobs and moves `survey.json`; a running survey is refused; remove deletes both; `owner` finds the survey.
- [ ] Implement, test, commit.

### Task 3: Index page

**Files:** Create `mcp/indexHtml.ts`; Test `tests/mcp/indexHtml.test.ts`.

**Produces:** `buildIndexHtml(jobs: JobManager, surveys: SurveyManager): string`; `writeIndex(jobs, surveys): string` (path written).

- [ ] Tests: a survey's areas appear under it and not among the lone scans; a scan with `report.html` gets a relative link; archived items sit in the archive section; the page has no `lat`/`lng` digits from the candidates and no `http`.
- [ ] Implement, test, commit.

### Task 4: Review export

**Files:** Create `mcp/review.ts`; Test `tests/mcp/review.test.ts`.

**Produces:** `jobReview(job, candidates, name)`, `surveyReview(survey, jobs, surveys, includeNames)` returning plain objects; `scrubEvidence(line: string): string`.

- [ ] Tests: no `lat`, `lng`, `outline`, `area` box or `sources` keys anywhere in the JSON; "Mapped road 12 m away (County Road 5)" becomes "Mapped road 12 m away"; "State well record 30 m away: Oil well, active, ACME #1" becomes "State well record 30 m away"; names are "Area N" unless asked.
- [ ] Implement, test, commit.

### Task 5: Tools and wiring

**Files:** Create `mcp/libraryTools.ts`; Modify `mcp/server.ts`, `mcp/tools.ts` (`list_jobs` hides archived, `archived: true` shows them), `docs/mcp.md`, `docs/ROADMAP.md`; Test `tests/mcp/libraryTools.test.ts`.

**Produces:** `createLibraryTools(jobs, surveys, { open })` with `archive_scans`, `unarchive_scans`, `delete_scans`, `open_index`, `review_export`.

- [ ] Tests: the Review Focus cases above, plus `review_export` writing `review.json` and answering with a privacy note.
- [ ] Implement; the server rewrites the index at start and when a job stops.
- [ ] `npm test`, `npx tsc --noEmit -p .`, `npm run build`, `npm run mcp:build`; commit.
