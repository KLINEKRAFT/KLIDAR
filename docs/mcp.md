# KLIDAR in Claude Desktop

KLIDAR has a local connector for Claude Desktop on the Mac. With it, Claude can run long area scans for you, look at the results and write a report with pictures. Everything runs on your Mac.

- It never reads or writes KLIDAR's database (your finds and known sites stay where they are).
- It has no public web address. The live view and the interactive report are pages only this Mac can open, at a private address kept in `~/.klidar/live-view.json` so an open page reconnects after Claude Desktop restarts.
- It reads public USGS lidar, stream, pond and well data for the area you ask about, the same as the app does.
- For a report it also asks the USDA aerial photo service (`apps.geo.fpac.usda.gov`, the NAIP image service the app's Aerial photos layer uses) for a photo of the scanned area and of each top possibility. The photos are kept in the scan's `aerial/` folder so each is asked for once. That is the only other request it makes.
- Reports are saved in `~/Documents/KLIDAR Reports`, one folder per scan. Nothing is uploaded.

Every result is a possibility found by shape, never a confirmed site. Never dig, probe or visit; see the laws in each report.

## Set it up (once)

1. Install Node.js 20 or newer from nodejs.org (the LTS installer is fine). In Terminal, `node --version` should print v20 or higher.
2. Get the code and build the connector:

   ```bash
   git clone https://github.com/KLINEKRAFT/KLIDAR.git ~/KLIDAR
   ```

   ```bash
   cd ~/KLIDAR && npm ci && npm run mcp:build
   ```

3. Find the full path to node (Claude Desktop does not always see your shell's PATH):

   ```bash
   which node
   ```

4. In Claude Desktop open Settings, Developer, Edit Config. That opens `~/Library/Application Support/Claude/claude_desktop_config.json`. Add KLIDAR under `mcpServers`, using the node path from step 3 and your user name:

   ```json
   {
     "mcpServers": {
       "klidar": {
         "command": "/usr/local/bin/node",
         "args": ["/Users/YOUR-NAME/KLIDAR/mcp/dist/server.mjs"]
       }
     }
   }
   ```

5. Quit Claude Desktop fully (Cmd+Q) and open it again. KLIDAR shows up in the tools menu of a new chat.

To update later: `cd ~/KLIDAR && git pull && npm ci && npm run mcp:build`, then restart Claude Desktop.

## Use it

Ask in plain words, for example:

- "Scan west -100.05, south 30.00, east -100.00, north 30.05 with KLIDAR and call it Test Ridge."
- "How is the Test Ridge scan going?"
- "Show me the top 5 possibilities."
- "Write the report with sheets for the top 10."
- "Open the interactive report."
- "What did I keep on the Test Ridge scan?"
- "How is the survey going? Open the live view."

The tools:

| Tool | What it does |
| --- | --- |
| `scan_area` | Starts a background scan of a box (up to 3000 km2) and returns a job id and an estimate. |
| `scan_status` | Progress, tile counts (scanned, no lidar, unread, to go), the measured pace and time left while it runs, whether the look-alike checks were reached, and the best possibilities so far; the overview map once it is done. |
| `list_jobs` | The scans saved on this Mac. |
| `list_candidates` | Possibilities best first, with score, position, size, look-alike, evidence and the decision you made in the report ("decision: kept", "decision: not sure", "decision: rejected (pond dam or spoil)"). `decision` lists only the picks kept (`keep`), not sure (`unsure`), rejected (`reject`), or not decided yet (`none`). |
| `candidate_views` | Pictures of up to 6 possibilities: hillshade, openness and 0.25 m contours. |
| `write_report` | Shows the report, the overview map and the top candidate sheets in the chat, and saves `report.md`, the interactive `report.html`, `overview.png` and the sheets in the job folder. `coordinates: false` leaves every latitude and longitude, and the lidar project name, out of `report.html`; the scan, survey and area names stay. The file shows the decisions as they stood when it was written. With `survey_id` in place of `job_id` it writes `survey.html` in the survey folder (see Bulk surveys). |
| `open_report` | Opens the interactive report in your browser through the connector's page server, where Keep, Not sure and Reject are saved. It does not need `write_report` first. If the page server cannot start, it opens the saved `report.html` (`survey.html` for a survey) instead. Takes `job_id` or `survey_id`. |
| `write_showcase` | Writes `showcase.html` in the scan's folder (the survey's folder with `survey_id`) and opens it: a picture page of the best possibilities. By default the chapters are the picks you kept; with nothing kept, the top five by score, marked as not reviewed. `picks` takes a rule instead (`min_score`, `limit`, `ranks`), `doubts` sets a pick's main doubt by rank, and `title` sets the page title. Coordinates are left out unless `include_coordinates: true`. |
| `resume_scan` | Carries on with a stopped scan and retries tiles that could not be read. |
| `rescan_area` | Scans the same ground as an earlier scan again on the current engine. The earlier scan is kept. |
| `cancel_scan` | Stops a scan and keeps what it found. |
| `open_live_view` | Opens a live map of the running survey or scan in your browser (or the one you name): tiles fill in as they are read, with the possibilities found so far, and Pause and Resume buttons. Only this Mac can reach it. |
| `open_index` | Rewrites `index.html` at the top of the reports folder and opens it: every survey and scan with a link to its report. |
| `archive_scans` | Moves one scan, one survey, or everything older than N days into the `Archive` folder. Nothing is deleted. |
| `unarchive_scans` | Brings an archived scan or survey back. |
| `delete_scans` | Deletes one scan or survey for good, only after `confirm: true`. |
| `review_export` | Writes `review.json` for a scan or survey: scores, sizes, evidence, timings and your decisions, with no locations. |
| `import_survey` | Reads one file listing many areas, checks it, and (with `start: true`) queues every area. Without `start` it only previews. |
| `survey_status` | Progress of a bulk survey, or the list of surveys when no id is given. |
| `survey_candidates` | One ranked list across every area of a survey, with each pick's decision and the same `decision` filter as `list_candidates`; also saves `survey.md` (every pick, without decisions) in the survey folder. |
| `resume_survey` | Carries on with a stopped survey and retries areas whose tiles could not be read. |
| `cancel_survey` | Stops a survey and keeps what it found. |

About 15 seconds per 2 km tile, several at a time: 25 km2 takes about a minute, a county a few hours. A scan keeps going while Claude Desktop is open (the chat does not have to wait) and picks up where it left off the next time Claude Desktop starts.

## The live view

"Open the live view" (or "open the interactive report") starts a small page server on this Mac the first time you ask. The live view and the served report share it, its address and its token. It listens on `127.0.0.1` only, so nothing else on your network can reach it, and every request has to carry a random token. The page is one self-contained file that loads nothing from the internet, and it is never sent latitude or longitude: positions are worked out on the connector and sent as plain page units. Pause stops the scan and keeps what it found, and Resume carries on, the same as `cancel_scan` and `resume_scan`. The top row shows how long it has been running (Time running). That counts from when the scan or survey last started or resumed, so Pause stops it, Resume starts it again from zero, and a restart does the same. A page that is opened while a scan is paused or finished shows no time.

The address (the port and the token) is kept in `~/.klidar/live-view.json`, which only your Mac user can read, and is reused after a restart, so a page left open reconnects by itself. Claude opens the page in your browser but does not write the address into the chat. The server starts with Claude Desktop only when the live view has been used before and a scan or survey picked up where it left off; otherwise it starts on the first "open the live view".

A new token is made at the first start after 30 days, whenever the saved port is not available (the server then moves to another port, so an open page cannot find it: ask "open the live view" again), and when the file is damaged or other users could read it.

What is left to know:

- Anyone who can read `~/.klidar/live-view.json` as your Mac user could open the live view.
- A page left open keeps asking the saved port every 10 s while the connector is down. A program on this Mac that takes that port in the meantime, and lets it go before the connector is back, could learn the token.
- While the server runs, `index.html` in the reports folder holds the same links with the token in them (Live view, and Review for each scan's served report), and that folder may sync to iCloud. The links work only from this Mac. After Claude Desktop quits the links stay in the file until the index is next rewritten, and do nothing until the server is back.

## Bulk surveys

A bulk survey scans many areas from one file. Ask Claude, for example: "Import the survey file ~/Documents/areas.json and show me the preview", then "Start it".

Stopping a survey lets each area in hand finish the tile it is on, so `survey_status` shows those as "finishing the tile in hand" for up to a minute, then "stopped"; areas that never began show as "not started". `resume_survey` carries on with both.

The scan asks four public services for roads, wells, ponds and streams to mark look-alikes. When one cannot be reached the scan carries on without it, and `scan_status` and `survey_status` say which check was missed and on how many tiles. Scores on those tiles can run high, so two runs of the same area can differ by a possibility or two.

If the file cannot be opened, the answer names the path it tried and says whether no file is there or macOS blocked it. macOS can block the Downloads and Desktop folders; the simplest fix is to move the file into `~/Documents/KLIDAR Reports/`.

The file is `.json` or `.geojson`, at most 20 MB, with up to 1,000 areas and 5,000 tiles in all. It is only read on this Mac and is never uploaded. Three layouts work:

```json
{
  "name": "River terraces",
  "min_score": 50,
  "areas": [
    { "name": "Bend A", "lat": 30.02, "lng": -100.03, "radius_m": 800 },
    { "name": "Field B", "west": -100.05, "south": 30.00, "east": -100.03, "north": 30.02 },
    { "name": "Terrace C", "outline": [[-100.05, 30.00], [-100.03, 30.00], [-100.04, 30.02]] }
  ]
}
```

- A bare array of areas, without the outer object.
- A GeoJSON `FeatureCollection` of Polygon features, or Point features with `properties.radius_m`. The name comes from `properties.name`.

Each area has exactly one shape: a centre (`lat`, `lng`, optional `radius_m` from 50 to 20,000, default 500), a box, or an outline of `[lng, lat]` points. One area can be at most 3,000 km2. Areas that cannot be used are listed with their place in the file and the reason; the rest go ahead.

Two areas are scanned at a time. Each area becomes an ordinary scan job, kept inside the survey's folder at `surveys/<id>/areas/`, so `candidate_views`, `write_report` and `open_report` work on it with the job id that `survey_candidates` gives. The survey itself is kept in `surveys/<id>/` inside the reports folder and carries on after Claude Desktop is reopened. Areas with no 1 m lidar are only found out once scanned, and are listed by `survey_status`.

### The survey report

`write_report`, `open_report` and `write_showcase` take a `survey_id` in place of a `job_id` (give one or the other, never both) and then work across every area of the survey.

- **What it shows.** The top is the run summary: the tiles scanned as the large number, then the possibilities, how many score 60 or more and how many you have reviewed, and under the hairline one line per area with its tiles, the minutes it took (or its state while it is not finished) and a hairline bar scaled to the largest area. Below it are the same map, list and review as one scan's report, across every area: the map is the survey's real tile layout, as the live view draws it once finished, with unread and no-lidar tiles left blank, and the list is the ranked list `survey_candidates` gives, each row with its area's name. There is no aerial photo of the survey map; the LIDAR to AERIAL slider appears with the selected possibility and fades only its close-up.
- **The saved file.** `write_report` with a `survey_id` writes `survey.html` in the survey folder, beside `survey.md`, with the top possibilities across the survey in full (`top`, 10 by default), and shows the survey map in the chat. Like `report.html` it is a read-only snapshot that loads nothing from the internet.
- **The served page.** `open_report` with a `survey_id` (or Review survey in the index) opens the survey through the page server. Its addresses are `/report/<survey id>/...`, the same routes as a scan's: the page, its data, the survey map as `overview.png`, a possibility's detail and pictures under `pick/<id>/`, the coordinates, `decide` and `showcase`. The survey map is drawn once and kept in the survey's `cache/` folder until an area reads more tiles. A possibility's pictures, points and aerial photo are kept in the folder of the area scan it belongs to, as they are for that scan's own report.
- **Decisions.** Each area is its own scan, so Keep, Not sure and Reject on the survey page are saved in `decisions.json` in that area scan's folder. The same decision shows in that scan's own report, in `list_candidates` and in `survey_candidates`, and the other way round.
- **The showcase.** `write_showcase` with a `survey_id`, or BUILD SHOWCASE on the served survey page, writes `showcase.html` in the survey folder from the picks kept in every area, best first. Ranks in `picks` and `doubts` are the survey's overall ranks, the hero and plate 0 are the survey map, and without coordinates the title is "Survey of" and the date and no area name is in the file.

## The interactive report

The report is one page that opens two ways.

- **Served** (`open_report`, or Review in the index): the connector's page server sends the page, the same server and address as the live view. Every possibility can be opened, not only the top ones: its pictures, points and aerial photo are read when you first select it and kept in the scan's `cache/` folder. This is where you review: each possibility has KEEP, NOT SURE and REJECT, and a reject can carry a reason (Pond dam or spoil, Pad or building, Road cut or fill, Natural knoll or terrace, Tree throw or brush pile, Pit or quarry, Fence or field edge, Lidar artifact, Other) and a note. Each choice is saved at once in `decisions.json` in the scan's folder, keyed by the possibility itself rather than its rank, so it stays put when a resumed scan moves the ranks and it is still there after Claude Desktop restarts. Latitude and longitude are sent to the page only when you press Show coordinates. If the page server cannot start, `open_report` opens the saved file instead and says so.
- **Saved file** (`report.html` in the job folder): written by `write_report`, it loads nothing from the internet and is never uploaded. It is a snapshot: it shows the decisions as they stood when it was written, read-only, with the line "Open through Claude to review", and `write_report` writes it again.

Claude can read the decisions: `list_candidates` and `survey_candidates` show each one and filter by it, so "what did I keep on the Test Ridge scan" works in the chat. A survey's decisions are saved in each area scan's own folder.

What the page shows:

- At the top: the scan's name, date, tiles and engine, the number of possibilities, how many score 60 or more, the top score, and how many were too large to judge; on the served page, how many you have reviewed, kept and marked not sure.
- The hillshade of the scanned ground with a ring on every possibility, beside the ranked list (rank, size and height, look-alike, score and a hairline score bar). Selecting a ring or a row selects the same possibility in both. Sort by score, size or height; filter by lowest score and look-alike.
- Under the map a slider from LIDAR to AERIAL fades a USDA aerial photo over the hillshade, and over the selected possibility's hillshade. With no aerial photo the slider is not shown. In the file, all the photos are asked for at once when the report starts; any not in within 20 seconds is left out and the report is written all the same. Photos already kept in the scan's `aerial/` folder are always used, so writing the report again fills in ones that were late.
- The selected possibility, below: hillshade, openness and 0.25 m contours with its size drawn as a ring, the score parts as bars (scales, dome, roundness, height, then what was taken off), the evidence lines, its coordinates with Copy and a Hide coordinates switch, and the lidar points in 3D as on the phone: drag to turn and tilt, pinch or use Zoom to move in, colour by height, class or brightness, stretch the height, and split the classes into layers. If the points cannot be read in time, a simpler turning relief of the ground is shown instead. A point cloud is kept in the scan's `cache/` folder the first time it is read, by the served page, the saved report or the showcase, and all three use the kept one from then on; one that arrives late is still kept, so writing the report again fills it in.
- In the file, the top possibilities (the `top` of `write_report`, 10 unless you ask for up to 30) are there in full. The rest show their row and ring and the line "Open through Claude to see this pick."
- With `coordinates: false` the file holds no latitude or longitude at all, not only hidden ones, and no lidar project name (the 3D view's line shows only the year). The scan, survey and area names stay: for a page to show others, use `write_showcase`.
- The laws and the reporting number are in `report.md` and the chat report, not on this page.

Pictures sent to the chat are kept small so the chat can carry them: the overview is a reduced copy, and the sheets stop when the limit is reached. The full-size files are always in the folder. The chat pictures and `overview.png` keep their numbered marks; the page draws its own rings.

## The showcase

`write_showcase`, or BUILD SHOWCASE at the right of the served report's top line, writes `showcase.html` in the scan's folder and opens it. Like the saved report it is one self-contained page that loads nothing from the internet and is never uploaded.

- **Which picks.** The picks you kept, best first, up to twelve. With nothing kept, the top five by score, and the page says they are not reviewed. Claude can pass a rule instead, such as everything scoring 85 or more, a limit, or named ranks, so a result asked for in the chat is built by this tool and not by hand. A rule that matches nothing writes nothing and says so, and so does a scan with no possibilities.
- **Each chapter.** The hillshade with an aerial photo swipe, the openness and contours, the 3D view of the points (it turns slowly by itself, and stops when reduced motion is on; a pick you opened in the served report already has its points kept, so its chapter always has them), the score, the size, up to three evidence lines and the main doubt: your note for that pick, else the doubt Claude passed for it, else the engine's look-alike, else the weakest score part.
- **Print version.** A light folio for paper: a title page, the overview with numbered marks, a ledger of every pick and one plate per chapter.
- **Coordinates are off by default.** The file then holds no latitude or longitude, no area box, no scan name (the title is "Scan of" and the date unless you set one) and no lidar project name, which often carries a place name; evidence lines pass through the same scrub as the review file. `include_coordinates: true` puts them in. The button always builds without coordinates.
- **What that does not do.** A showcase without coordinates is still not anonymous: someone who knows the ground could match the aerial photo or the hillshade. The tool's answer says so every time.

## What the scan looks for

- Rises 8 to 60 m across and 0.4 m or more high, scored on shape.
- Since engine 0.6.0, also large rises 60 to 200 m across that are at least 1.5 m high with steep sides. These are listed with the note "larger than the usual 8 to 60 m target" and have no score-part bars.
- A small rise with eight or more other small rises within 150 m is marked "Pimple mound field" and scores 25 to 40 points lower. Since engine 0.7.0 this only applies when the neighbours are low (typically under about 0.5 m), so a group of taller built mounds is not marked down.
- Since engine 0.7.0, a rise under 15 m across within 40 m of a mapped road (US Census TIGERweb) is marked "Roadside fill or spoil" and scores 25 points lower. The scan asks the Census service for the roads in the scanned box; if that fails, the scan carries on without the check.
- A dip all the way round a round rise is noted in the evidence ("Dip all the way round, N m") but does not change the score. Engine 0.7.0 added up to 12 points for it; engine 0.7.1 took that out after it lifted a knob in a borrow pit and a lump in pitted ground to the top of a Spiro scan.
- Since engine 0.8.0, a rise whose surrounding ground sits in a dug hollow is marked "Rise in a pit or hollow" and loses 25 points, and a rise with 5% or more of the ground within 60 m pitted or broken is marked "Pitted or broken ground" and loses 15 to 30 points. One borrow pit beside a rise is not enough to trigger it.
- Large rises are labelled "Large rise, natural or built": at that size the shape alone cannot tell a natural knoll from a large built mound.
- Since engine 0.9.0, mounds built close together on shared ground are also listed one by one (before, the whole group was traced as one wide rise and the mounds in it were missed), and a mound with a thin apron or a low tail is measured on its core. The wide rise is still listed as a large rise.
- Since engine 0.9.1, height earns full marks from 1 m up (before, from 0.5 m). A 0.5 m rise scores 10 points lower than it did and a 0.7 m rise 6 lower. Low rises are still listed; they rank below taller ones of the same shape.
- Since engine 0.9.2, the pond check ("Pond dam or spoil") counts in full only for a rise that is not round, and not at all for a clearly round one: a dam or spoil bank follows the water's edge, while a built mound beside a water-filled borrow pit is round. Up to 12 large rises are listed per scan (before, 5).
- Since engine 0.9.3, large mounds standing on shared raised ground are listed one by one as large rises (before, the group was traced as one rise wider than 200 m and none was listed).
- Since engine 0.10.1, the side slope of a large mound split from a joined rise is measured from that mound's own foot (before, a mound standing on high shared ground could read 0% and be dropped).
- Since engine 0.10.2, a rise that is not round loses up to 15 points for level water 8 to 80 m from its foot ("Spoil near a pond"), and any rise that is not itself pad-shaped loses 25 for a low flat square pad within 30 m ("Beside a pad").
- Since engine 0.11.0, three score fixes. A rise traced twice (as the core of a shared footprint and as a part split from it) is listed once: two rises sharing more than half of the smaller one's footprint keep only the higher score. "Seen at scales" is read at radii tied to the rise's own width (R, 2R and 4R, never under 5 m) over its core, not at fixed 5, 15 and 36 m boxes at its centre, so a wide flat-topped mound can now reach 3 of 3. Height earns full marks from 1 to 8 m (before, 1 to 4 m) and none from 12 m. Scores from 0.11.0 are not comparable with earlier sightings.
- Since engine 0.11.1, a small mound standing on a large platform is listed with it: rises are only merged as duplicates within one pass (in 0.11.0 the lower-scoring of the two was dropped, often the platform).
- Since engine 0.12.0, every pick carries a kind (mound, platform, large rise, ridge; ring and group are named but not found yet), kept in the scan files, the review file and the report data. A flat-topped rise at least 1 m high, clear on seven or eight sides, with a solid footprint and sides of 15% or steeper is a "Possible platform mound": it is scored on a flat-top match and how solid its footprint is, not on a dome match and roundness, and its evidence gives its footprint, its level top and its sides. KLSS gives it form PL, with criteria M1 "Flat-top match" and C1 "Solid footprint". A flat square rise is called "House or well pad" only with a reason: a state well record beside it, a mapped road within 40 m, a bank against it (clear on six sides or fewer), or under 1 m high; without one it says a platform mound and a pad look alike there. Text lines say "look-alike: none" where they said "look-alike: Unknown", and a ridge's line leads with its own name instead of calling it a look-alike. The report page has a KIND filter beside LOOK-ALIKE.
- Since engine 0.12.2, a small rise with open water within 12 m of its foot (was 8 m) is marked "Pond dam or spoil" unless it is round and at least 1.5 m tall. A dip with no gap all the way round a round rise adds 6 points and the flag `ring-hollow`, and its evidence says cattle wear the same ring round a feeder or bale. candidates.json is saved best first with its rank; tiles still unread when the rest are done get one more pass after a minute; elevation below -500 m counts as no-data, so an older survey fills it.
- Since engine 0.8.1, a large rise scores at most 70. It gets far fewer checks than a small rise, so it no longer ranks above a strong small one. When the limit applies the evidence says "Score held at 70".

## Keeping the reports folder in order

`index.html` at the top of the reports folder lists every survey and scan with its date, state, counts and a link to its saved report (Report), and while the page server runs a Review link to the served report where decisions are made. A survey's line also links to its saved `survey.html` (Survey report) once written, and to its served report across every area (Review survey). The connector rewrites it when a scan stops and when it starts; "Open the KLIDAR index" opens it. It shows no coordinates and loads nothing from the internet.

The folder is laid out like this (names made up):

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
  2026-01-04-1400-example-scan/      (a lone scan)
```

A survey is one folder, with its area scans inside it under `areas/`. A lone scan sits at the top level. Archiving a survey moves that one folder to `Archive/surveys/<id>/`, area scans inside it.

Scans made before this layout kept a survey's area scans at the top level beside everything else. The first time the updated connector starts, it moves them into their surveys by itself, by renaming folders only: nothing is copied, overwritten or deleted, and a scan whose new place is already taken is left where it is and keeps working (the connector names it in its log). It checks again at every start. After that, do not run a connector build from before this change against the folder: it would not find the area scans, and resuming a survey there would scan its areas again.

Do not move or rename the scan folders by hand: the connector finds each scan by where its folder lies. Ask Claude instead:

- "Archive everything older than 30 days" moves stopped scans and surveys into `Archive/`. Their reports still open, and they are left out of the lists.
- "Bring that survey back" restores one.
- "Delete the test survey" removes it for good. Claude is told to ask first, and the tool does nothing without `confirm: true`.

A survey's area scans are archived, restored and deleted with the survey, never one at a time. A running scan or survey is never moved or deleted. `older_than_days` counts back in 24-hour days from now to each scan's start time. `write_report` still works on an archived scan and writes into its folder inside `Archive`.

Scores change when the scan engine changes, so a scan from an earlier engine is marked "old" in the index, in `list_jobs` and in `scan_status`. `rescan_area` starts a fresh scan of the same ground on the current engine and leaves the earlier one in place.

## Review file

"Write a review file for that survey" saves `review.json` in the scan's or survey's folder. It is for checking how the scanner did without saying where: engine, timings, tile counts, missed look-alike checks, and each possibility's rank, score, size, look-alike label, score parts, evidence and your decision (`keep`, `unsure` or `reject`) with its reject reason. It leaves out coordinates, outlines, area boxes, lidar project names and the names of roads and wells, and it replaces scan and area names with "Area 1", "Area 2" unless you ask for names to be kept; that version is saved as `review-named.json` beside it, so the one without names is never overwritten. A reject reason from the fixed list is always written; a reason typed as free text, and any note, can name a place or a person, so they are written only to `review-named.json`. Nothing is sent anywhere: the file is written to this Mac and sharing it is your choice.

## Settings

Optional `env` entries in the config:

- `KLIDAR_REPORTS_DIR`: another folder for reports.
- `KLIDAR_CONCURRENCY`: how many tiles to scan at once (default: CPU cores minus one, at most 4).
- `KLIDAR_LIVE_STATE`: another file for the live view address (default: `~/.klidar/live-view.json`).

## If something goes wrong

- KLIDAR does not appear: check the node path and the server path in the config, then restart Claude Desktop. Its log is in `~/Library/Logs/Claude/mcp-server-klidar.log`.
- Tiles "could not be read": the USGS lidar index sometimes times out. Ask Claude to resume the scan later; only the missing tiles run again.
- A scan sits still: the log has a line when each scan starts and finishes, one for each tile that could not be read (with the reason), and a line when a running scan has finished no tile for 10 minutes, naming the tiles still out. A tile that takes over 4 minutes is stopped and tried again. Search the log for `klidar: scan`; the lines name the scan, so check before pasting them anywhere.
