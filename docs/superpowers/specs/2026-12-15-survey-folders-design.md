# Survey folders: design

2026-12-15. Approved by Colin on 2026-12-15. Plan: `docs/superpowers/plans/2026-12-15-survey-folders.md`. No coordinates and no real scan names are recorded here; the folder names below are made up.

## Why

A bulk survey makes one scan folder per area, and every one of them lands at the top of `~/Documents/KLIDAR Reports`. After three large surveys the top level held 434 scan folders, 321 of them area scans. Colin opened the folder in Finder and could not find anything. He wants a folder he can read at a glance.

`index.html` already groups area scans under their survey. The folder itself does not, and moving folders by hand breaks the connector: `JobManager` finds a scan only at `<reports>/<id>/` or `<reports>/Archive/<id>/` (`mcp/jobs.ts`, `load` and `folder`).

## What Colin sees

Before, for one survey of 172 areas:

```
KLIDAR Reports/
  2026-01-05-0900-area-001/
  2026-01-05-0900-area-002/
  ... 170 more, mixed in with every other scan
  surveys/2026-01-05-0900-example-survey/survey.json
```

After:

```
KLIDAR Reports/
  index.html
  Archive/
  surveys/
    2026-01-05-0900-example-survey/
      survey.json  survey.md  review.json
      areas/
        2026-01-05-0900-area-001/
        2026-01-05-0900-area-002/
  2026-01-04-1400-example-scan/      (a lone scan, where it is today)
```

- A survey is one folder. Its area scans sit inside it under `areas/`.
- A lone scan stays at the top level, as today.
- Archiving a survey moves that one folder to `Archive/surveys/<id>/`, area scans inside it.
- Everything he asks Claude for keeps working with the same ids: reports, the live view, candidates, archive, delete, the index.
- The first time the updated connector starts, the area scans already on the Mac move into their surveys by themselves.

On his Mac today that takes the top level from 336 scan folders to about 15.

## Goals

- The top level of the reports folder holds lone scans and a few fixed folders, never a survey's area scans.
- One survey, one folder: easy to see, copy, zip or delete as a unit.
- The move for existing scans is automatic, safe to run twice, and loses nothing.

## Non-goals

- Moving lone scans into a `scans/` folder. They stay where they are.
- Changing job ids, survey ids, tool names or tool inputs.
- Sorting by date, engine or place.
- Touching files the connector does not own (`mound-list.csv`, `mound-list-work/`, `survey-files/`). It already skips any folder without a `job.json`; keep that.
- Changes to the phone app, Supabase or Vercel. This is the Mac connector only.

## Anti-goals

- A migration that deletes, copies or overwrites. It only renames folders, and skips when the destination already exists.
- Moving anything that is running.
- Two layouts that both have to be supported forever. After the migration the old flat place for area scans is read only so a folder left behind is not lost.
- Anything that leaves the Mac. Privacy rules in `CLAUDE.md` hold; fixtures use made-up ground only.

## Constraints

- `KLIDAR_REPORTS_DIR` still chooses the folder.
- The scan report branch (`claude/admiring-lovelace-k3jpvf`, PR 67) is in flight and changes `mcp/jobs.ts`, `mcp/tools.ts`, `mcp/server.ts` and adds `mcp/report/*`, `mcp/decisions.ts`. It keeps `decisions.json` and `cache/` in the job folder. Build this after that branch merges, or on top of it.
- The connector speaks MCP over stdout, so the migration logs to stderr.
- After the migration has run, a connector build from before this change must not be run against the folder. It would not find the area scans, and resuming a survey there would scan its areas again. Open connector branches need rebasing on `main` once this merges.
- The reports folder may sync to iCloud. Renames inside the folder are fine; nothing is written outside it.
- Tests first, suite green, `tsc` clean. No emojis. One PR, merged only when Colin says so.

## Approaches considered

1. **Area scans inside the survey folder (picked).** `surveys/<survey-id>/areas/<job-id>/`. The folder then shows the same grouping the index already shows. Archiving a survey becomes one folder move, where today it is one rename per area and can stop half-way. Cost: `JobManager` must know where each job lives, and scans already on disk need moving.
2. **Leave the folder flat and rely on `index.html`.** No code. Rejected: the index already does this, and the complaint is about the folder.
3. **Date folders (`2026-12/...`).** Simple to build. Rejected: a survey's 172 areas still spill into one month folder beside unrelated scans, and a survey running past midnight splits in two.

Colin handed over how it gets built; approach 1 is my pick.

## How it works (decided)

- **Where a job lives.** `JobManager.folder(id)` stays the single answer, and every path to a job's files goes through it. Today `archive`, `unarchive` and the id-collision check in `start` build paths with `join(this.dir, id)` directly; those change. `mcp/indexHtml.ts`, `mcp/libraryTools.ts`, `mcp/tools.ts` and the live view already call `folder()` and need no path changes.
- **Loading.** `JobManager` reads jobs from four places: `<reports>/`, `<reports>/Archive/`, `<reports>/surveys/*/areas/` and `<reports>/Archive/surveys/*/areas/`. As today, where the folder lies decides whether a job is archived.
- **Starting an area scan.** `SurveyManager.pump` starts each area with `jobs.start(box, ...)`. It passes the survey's `areas` folder as the job's home, and the job folder is made there.
- **Unique ids.** Job ids stay unique across the whole reports folder, since tools take a bare `job_id`. The collision check covers all four places.
- **Archive and unarchive of a survey.** One rename of the survey folder, then each area job's archived state is updated and saved. Delete works as today (each area scan, then the survey folder) and leaves nothing behind. The rule that an area scan is never archived or deleted apart from its survey stays (`target` in `mcp/libraryTools.ts`).
- **Migration.** Runs at every connector start, after jobs and surveys are loaded and before interrupted work is resumed, so nothing is running. It keeps no "done" flag, so area scans that turn up in the old place later are moved too. For each survey, live or archived, each area job still in the old place (`<reports>/<id>/` or `<reports>/Archive/<id>/`) is renamed into that survey's `areas/` folder. Where the survey lies decides: an area job found in `Archive` while its survey is live moves to the live survey. A destination that already exists, or a rename that fails, is logged and skipped, and that job keeps working from where it is. Running it again with nothing to move does nothing.
- **Index.** Links are built relative to the reports folder from `folder()`, so they follow. `index.html` is rewritten after the migration.
- **Words.** `start_survey`'s answer says results are saved "in the survey folder" (today: "and the job folders beside it"). `docs/mcp.md` is updated: the survey section, and "Keeping the reports folder in order" gets the layout above.

## Left to the builder

Settled in the plan: a job's home is remembered in memory from where it was loaded, the subfolder is `areas`, an area folder whose `survey.json` is missing still loads as a job, and the migration reports on stderr.

- Tests, all with made-up ground:
  - a new survey's area jobs are created under its `areas` folder and none at the top level;
  - `candidate_views`, `write_report`, `open_report` and the live view work on an area job by id;
  - archiving a survey moves one folder and every area job reads as archived after a restart; unarchive reverses it;
  - deleting a survey leaves nothing behind;
  - the migration moves flat area folders into their surveys, handles an archived survey, skips an existing destination, and changes nothing on a second run;
  - a survey interrupted mid-run resumes after the migration;
  - a lone scan is untouched;
  - index links for area reports resolve.
- Check on the real folder before the PR is called done: counts before and after from `list_jobs` match, with and without archived.

## The folder on Colin's Mac, 2026-12-15

For sizing the migration. Counts only.

- 3 live surveys with 321 area scans between them (100, 172 and 49).
- 2 archived surveys with 22 area scans each.
- 15 lone scans at the top level and 7 lone scans in `Archive`. More lone scans are being added today.
- Connector-owned: `index.html`, `surveys/`, `Archive/`. Not connector-owned: `mound-list.csv`, `mound-list-work/`, `survey-files/` (survey import files, moved there today).
- Cleared today through the connector: 57 early test scans and 5 test surveys deleted, 49 reference scans archived.

## Open with Colin

None blocking.

- Grouping only happens for surveys. A batch of related lone scans, such as the mound-list runs, still sits loose at the top level. Running such a batch from a survey file would group it with no further code.
- Later candidate: a `scans/` folder for lone scans, so the top level is only fixed folders.
