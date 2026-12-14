# Reports library: index page, archive and review export

Date: 2026-12-14. Approved by Colin ("both") after the options were laid out in chat.

## Why

The reports folder on the Mac fills with scan and survey folders named by timestamp, and nothing shows what is in them. Colin also wants scan output reviewed outside Claude Desktop without sending locations anywhere.

## Goals

- One page that lists every survey and scan with a link to its report.
- A way to put old scans out of sight, bring them back, and delete test runs, without breaking resume, status or reports.
- A file per scan or survey that carries what a reviewer needs (scores, sizes, labels, evidence, timings, missed checks) and no locations.

## Not goals

- No free-form reorganising of the folder by Claude: the connector finds jobs by their place in it.
- Nothing is uploaded or sent. The review file is written to disk; Colin chooses whether to share it.
- No change to scoring, and no change to the phone app.

## Approaches

1. **Give Claude Desktop file access to the folder.** Flexible, but a moved or renamed job folder is lost to `list_jobs`, resume and reports. Rejected.
2. **Mark scans as archived in `job.json` and leave them where they are.** Safe, but the folder stays cluttered. Rejected.
3. **Connector tools that move whole job folders into `Archive/` and keep track (chosen).** The folder is tidy, the connector still reads archived scans, and every move goes through code that keeps the records straight.

For review, sending reports automatically was ruled out by the privacy rule. A location-free export written on request was chosen over attaching the folder to a cloud session.

## Design

**Layout.** Active scans stay at `<reports>/<job id>/` and surveys at `<reports>/surveys/<survey id>/`. Archived ones move to `<reports>/Archive/<job id>/` and `<reports>/Archive/surveys/<survey id>/`, with `archived: true` in their JSON. A survey's area scans are archived, restored and deleted with the survey, never alone.

**Rules.** A running scan or survey cannot be archived or deleted. Deleting needs `confirm: true`; without it the tool says what would go. Archived scans are left out of `list_jobs` and `survey_status` lists unless asked for, and are not resumed at start-up.

**Tools.**

| Tool | Does |
| --- | --- |
| `archive_scans` | Archive one scan, one survey, or everything finished more than N days ago. |
| `unarchive_scans` | Bring one scan or survey back. |
| `delete_scans` | Delete one scan or survey for good, after `confirm: true`. |
| `open_index` | Rewrite `index.html` and open it. |
| `review_export` | Write `review.json` for a scan or survey. |

**Index page.** `<reports>/index.html`, rewritten when a scan stops, after archive, restore or delete, at start-up and by `open_index`. Surveys list their areas beneath them; scans that belong to no survey are listed on their own; the archive is a closed section at the bottom. Each row has the date, name, state, tiles, possibilities, best score, engine and a link to `report.html` when it exists. It shows no coordinates, loads nothing from the internet, and says the entries are possibilities only and the folder is private.

**Review export.** `review.json` in the scan's or survey's folder. It holds: engine, min score, created and finished times, seconds taken, tiles read, failed tiles with their error codes, tiles with no lidar, missed look-alike checks, area in km2, and each possibility's rank, score, size, height, look-alike label, score parts and evidence. It leaves out coordinates, outlines, the area box, lidar source names, and names of roads and wells in the evidence. Area and scan names are replaced by "Area 1", "Area 2" unless `include_names` is true, because a name can give a place away. The tool's answer and the file itself carry a privacy note.

## Left to the builder

File and function names, the page's styling (follow `mcp/reportHtml.ts`), exact wording.
