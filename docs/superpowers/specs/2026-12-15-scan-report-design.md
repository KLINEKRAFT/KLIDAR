# Scan report and showcase: design

2026-12-15. Approved by Colin on 2026-12-15. Plan: `docs/superpowers/plans/2026-12-15-scan-report.md`.

Mockups: the "KLIDAR scan report options" design canvas. The boards that count are "R2 Report: A1 map, A2 buttons, aerial slider", "R2 Showcase: B1 with aerial swipe", "B2 Survey folio (light, printable)" and "C Long-run opening". They are built from the Moundville test scan (engine 0.8.1, 13 possibilities). The mockups have square corners and fake the 3D view; the real pages use the chamfered cuts in `CLAUDE.md` and the real point view.

## Why

A finished scan comes out three different ways today: `report.html` from `write_report`, hand-built pages such as the rivers `report-85`, and slide decks. None share a look and none match the live survey map. Colin wants one consistent, good-looking result every time a scan, a long survey or a search run from the chat finishes. He wants to judge each pick against a real aerial photo, record his decision, and get a page worth showing from the picks he kept.

## What Colin sees

### The report (one scan)

Gunmetal, Geist and Geist Mono, hairlines, one accent. Same family as the live survey map.

- **Top:** KLIDAR, the scan name, date, tiles, engine. One large number (possibilities), then score 60+, top score, too large to judge.
- **Map and list, side by side:** the hillshade of the scanned ground with a ring on every possibility, and the ranked list beside it (rank, score, size, look-alike, a hairline score bar). Selecting a ring or a row selects the same pick in both. Sort by score, size or height. Filter by lowest score, look-alike and decision.
- **Aerial slider under the map:** LIDAR on the left, AERIAL on the right. It fades a real aerial photo over the hillshade. The same slider fades the selected pick's close-up.
- **The selected pick, below:** hillshade, openness and 0.25 m contours with the ring drawn by the page, the score parts as hairline bars, the evidence lines, and the 3D point view as today.
- **Review buttons:** a large KEEP (the one accent fill on the page), then NOT SURE and REJECT. A decision marks the row and the ring and moves to the next pick with no decision. Keys: K, N, R, and the arrows to move. The list header counts reviewed, kept and not sure.
- **Reject reasons:** REJECT offers one-tap reasons: pond dam or spoil, pad or building, road cut or fill, natural knoll or terrace, tree throw or brush pile, pit or quarry, fence or field edge, lidar artifact, other. A reason is optional. Any decision can carry a short note.
- **Coordinates:** shown with Copy as today, with a switch to hide them.

### The survey report (many areas)

Opens like board C: tiles scanned as the large number, then possibilities, the strong count, how many were reviewed, and one hairline bar per survey area with tiles and time. Under it, the same map, list and review as one scan, across every area: the map is the survey's real tile layout (the live view's finished frame) and the list is the ranked list `survey_candidates` gives.

### The showcase

Built from the picks Colin kept. Dark, large pictures, slow motion.

- **Hero:** the hillshade full width, drifting slowly, with the name set large and one plain sentence.
- **Numbers band:** possibilities, score 60+, top score, tallest and widest rise.
- **One chapter per pick:** a large picture that swipes between lidar and aerial when dragged; a large chapter number; size as the heading; rank, score and look-alike; three evidence lines; THE MAIN DOUBT. Under it four squares: openness, contours, the real 3D point view turning slowly, and the aerial.
- **Also on this scan:** the picks that are not chapters, as small squares with score and size.
- **Print version:** a switch to the light folio (board B2): numbered plates, a ledger table of every pick, the tile as plate 0. Printing always uses it.
- **Coordinates:** not in the page at all unless Colin asks for them.

## Goals

- One look for every scan, survey and chat-made result.
- A real aerial photo over the lidar, on the map and on every close-up.
- Decisions and reject reasons that stay saved, that Claude can read, and that reach the review file.
- A showcase that builds itself from what was kept, with no hand-built pages.
- Reports that still open by double-click with Claude Desktop closed.

## Non-goals

- The phone app. This is the Mac connector only.
- Changing scores. Reject reasons are recorded and exported; the engine does not act on them here.
- Share links, uploads or any public address.
- A phone layout beyond not breaking at narrow widths.
- Carrying decisions over to a rescan. A rescan is a new scan and starts with none.
- Aerial on the survey's tile map. On a survey the slider fades the selected pick's close-up only.

## Anti-goals

- Anything leaving the Mac other than the connector's own requests for public lidar (USGS) and aerial photos (USDA). The pages load nothing from the internet.
- Coordinates, place names or real scan data in git, tests or fixtures. The repo is public (`CLAUDE.md` rule 4).
- Coordinates hidden by styling only. When they are off they are not in the file.
- A dashboard of boxed cards, or motion that suggests work that is not happening. Both were rejected for the live map.
- Copy that encourages visiting, digging or sharing a location (rule 3).

## Constraints

- `CLAUDE.md` holds: privacy, chamfered panels (9 px cuts on cards and buttons, 5 px on chips), accent fill only for the one primary action, no emojis, tests first, suite green, `tsc` clean, a PR per milestone, merge only when Colin says so.
- A page opened as a file cannot save to disk and cannot `fetch` other files, so the double-click report must stay one self-contained file, as `report.html` is now.
- `docs/mcp.md` must be updated: the new pages, the new routes, and the aerial request.
- No new runtime dependency is expected.

## Approaches

1. **Plain file only.** Everything in a self-contained `report.html`. Always opens, but decisions cannot be saved, so the showcase cannot build from them and Claude cannot read them. Rejected.
2. **Served only**, from the connector's page server (`mcp/live/server.ts`). Decisions save, every pick can load its pictures on demand. But a report would not open with Claude Desktop closed. Rejected.
3. **Both (picked).** `write_report` saves the self-contained file as a snapshot for looking. `open_report` opens the same page through the page server, where it can save decisions, load any pick on demand and build the showcase.

Colin handed over how it gets built; approach 3 is my pick.

## How it works (decided)

### Pictures

- **Clean pictures.** The overview is drawn without the baked numbers (`composeOverview`) and the candidate panels without the baked red circle (`candidatePanels`), as three separate images. The page draws rings and markers from the fractions it already gets (`fx`, `fy`). `report.md`, `overview.png` and the chat pictures keep the marked versions.
- **Aerial.** A new module asks the USDA NAIP image service for a JPEG of the same ground: once for the overview and once per pick, for the same UTM window as that pick's panels so the two line up pixel for pixel. It is the service the app's Aerial photos layer already uses (`NAIP` in `src/map/contextLayers.ts`, `apps.geo.fpac.usda.gov`), which holds the newest photos. The USGS NAIP Plus service is not used: the roadmap's Aerial year pick entry found it holds only Oklahoma 2021. A same-size request to the USDA service for the Moundville tile was tried on 2026-12-15 and lines up with the hillshade. Aerial that cannot be read in time is left out and that pick shows no slider; the report always arrives. Fetched aerial is kept in the job folder so it is asked for once.
- **3D.** The existing point view and its relief fallback, unchanged, in the report and the showcase. In the showcase it turns slowly by itself and stops under reduce-motion.

### The file and the served page

- **One page, two ways to open.** The same page code. As a file it carries its data inline (the top picks in full, as now: `top`, default 10, at most 30) and is read-only: it shows the decisions as they stood when it was written and says "Open through Claude to review". Its content security policy stays as strict as today.
- **Served.** New routes on the existing page server, with the same token, Host and Origin checks as the live view: the report page, its data, one pick's pictures, points and aerial on demand, and POSTs to save a decision and to build the showcase. On demand means every pick can be opened, not only the top ones; what is fetched is cached in the job folder.
- **Coordinates in the served page.** Following the live view, positions go to the page as page units. Latitude and longitude are sent only when Colin turns coordinates on.
- **`open_report`** starts the page server if needed and opens the served address, and falls back to the file when the server cannot start. `index.html` links to both.
- **Surveys.** `write_report` and `open_report` also take a `survey_id`. The survey's file is `survey.html` in the survey folder, beside `survey.md`.
- **The file is a snapshot.** It is not rewritten on every decision. `write_report` writes it again.
- **The chat is unchanged.** `write_report` still returns the report text, the overview and the sheets to the chat as it does now.

### Decisions

- **Saved in the job folder** as `decisions.json`: per pick a decision (keep, unsure, reject), an optional reason from the fixed list or free text, an optional note, and the time. Keyed by a stable id for the pick (tile plus position), never by rank, because ranks move when a scan is resumed.
- **Surveys.** Each area is its own scan, so a decision is saved in the folder of the scan the pick belongs to. The survey report reads and writes through to those.
- **Readable by Claude.** `list_candidates` and `survey_candidates` show each pick's decision and take a `decision` filter. "What did I keep on the Osage scan" then works in the chat.
- **In the review file.** `review_export` adds each pick's decision and reason. It still leaves out locations, and free-text notes are left out unless names are kept.

### The showcase

- **A new tool, `write_showcase`**, for a scan or a survey, and a Build showcase button on the served report. It writes `showcase.html` in the scan's folder, or the survey's folder for a survey, and opens it. Self-contained, loads nothing. The hero is the scan's overview; for a survey, the survey map.
- **Which picks.** The kept picks, best first. Or a rule passed by Claude (lowest score, a limit, or named ranks), so a chat-made result such as "everything scoring 85 or more" uses this tool and not a hand-built page. With nothing kept and no rule, the top five by score, marked as not reviewed.
- **The main doubt**, in this order: Colin's note for that pick; text Claude passes for that pick when it wrote the showcase from the chat; the engine's look-alike label when it is not "Unknown"; otherwise the weakest score part.
- **Coordinates off by default.** No latitude, longitude or area box in the file, evidence lines pass through `scrubEvidence`, and the title can be set so a scan name does not give a place away. `include_coordinates: true` puts them in.
- **What that does not do.** A showcase without coordinates is still not anonymous: someone who knows the ground can match the aerial photo or the hillshade. The tool's answer says so.
- **Print.** The light folio is the same file's second layout, chosen by the switch and always used by the print stylesheet.

### Tools for a closer look (second build)

- **Height patch.** Each pick carries its ground heights for the view window (centimetres, packed like the points, sampled down to about 256 cells a side when the window is larger).
- **Sun-angle slider.** The page shades the height patch itself, so the light's direction and height can be moved. The default matches today's hillshade (sun from 315).
- **Cross-section.** Two taps on a close-up draw a line and show the height profile along it, in metres, with the vertical stretch stated.
- **Older aerial years.** A year stepper on the aerial where older photos exist. The source is the one the app's Aerial year pick uses: the Microsoft Planetary Computer NAIP collection, with the years in `NAIP_PICKS`. Microsoft then sees the window asked for, as it does in the app. The builder confirms how to get a still picture of one window from it before building this part.

## Build order

Each is a PR.

1. The new report look on the file: clean pictures, map and list, the selected pick, aerial slider. `write_report` output changes; nothing is saved yet.
2. Served report: routes, decisions, reject reasons, keys, on-demand picks, `open_report`, the decision filter and the review file.
3. Showcase and print: `write_showcase`, swipe, real 3D, the folio, coordinates off.
4. Survey report: the run summary, the survey map and the list across areas.
5. Closer-look tools: height patch, sun angle, cross-section, then older years once a source is found.

## Left to the builder

- Route names, the shape of `decisions.json` and the stable pick id.
- How many picks the file carries in full and how large the file may get. Today's points alone are about 1.7 MB a pick.
- Aerial picture size and JPEG quality, and how long to wait for it.
- How the list stays quick on a survey with thousands of picks.
- Whether Geist is embedded or falls back to system fonts, as the live page does.
- Where the reject reason picker sits, and how a decision is changed or cleared.
- Tests: a decision survives a restart; the routes refuse a missing token, a wrong Host and a foreign Origin; a showcase written without coordinates holds no latitude, longitude, area box, road or well name; the aerial window equals the panel window; a pick with no aerial or no points still renders; the file opens with scripts unable to reach the network. Fixtures use made-up ground only.

## Open with Colin

None blocking.

- Settled 2026-12-15: the report keeps its one opening line saying every item is a possibility picked by shape. Colin is fine with that wording.
- Later candidates: a topo map layer beside the aerial, comparing two engine versions of the same ground, and bringing kept picks into the phone app.

## KLSS and the deck look (approved 2026-12-15)

Colin approved a mock-up of the report and showcase in the Osage Hills deck's language, with the casual wording replaced by the KLINEKRAFT Lidar Survey System (KLSS). Code: `mcp/klss.ts`.

- **Numbers.** Scans are KLS-YYYY-NNNN and surveys KLS-YYYY-NNN, counted in the order they were made within their year, archived ones included, so a number never moves (scans are archived, never deleted). A pick is KLA-YY-NNNN-RR: year, its scan's number and its rank in that scan. A survey's pick keeps its own scan's number and rank.
- **Form codes.** MD, PL, RG, EN, LN, EF. The engine finds rises only, so every pick is MD until the Oklahoma shapes work.
- **Diagnostic criteria** (replace the score parts): R1 relief in the full-marks band (1.0 to 4.0 m), S3 seen at three scales, M1 dome match 60%+, C1 roundness 60%+, X1 clear of look-alike flags. Each shows measured, needs and PASS or FAIL.
- **Class A to D:** A is 80+ with all five passing, B 60+ with four, C 40+ with three, D otherwise. A large rise with no score parts is classed by score alone.
- **Alternative interpretations:** each look-alike the engine flagged, heaviest first, with what it cost the score; the engine's own look-alike when none was flagged.
- **Provisional.** The thresholds and class rules are placeholders until the score fixes design (D1) sets them.
- **Look.** Mono eyebrow labels (orange, or ice for section heads), stat tiles with a 6 px top rule, numbers that count up once, a funnel of what survived each cut on the showcase, a sweep line on the showcase cover, and the footer "Unverified anomaly. Detected by shape only." The showcase cover has no headline sentence. All motion stops under reduce-motion.
