# Live survey map: design

2026-12-14. For Claude Code. Mockup: the "KLIDAR survey progress options" design canvas, artboard 1 (Live survey map).

## Why

Long scans and bulk surveys run for hours in the Claude Desktop connector on the Mac. Today the only way to see progress is to ask "check", which returns text. Colin wants to watch a survey run, see where it is, and see finds appear, without asking.

## What Colin sees

A browser page on the Mac, opened by asking Claude "open the live view" (or from a link in `index.html`). It looks like the mockup:

- Slow drifting contour lines behind everything, low contrast. Gunmetal colours, Geist and Geist Mono.
- Top row: KLIDAR, the survey name, time running, and Pause and Stop.
- A large percent, then tiles done of total and time left. Three numbers: candidates, score 60+, tiles per minute.
- A hairline progress bar.
- The tile map: every tile of the survey placed by its real position, so river strips look like river strips and skipped water and towns show as gaps.
  - Waiting: a faint 2 px dot.
  - Scanning: thin accent outline, breathing, with a 1 px line moving down it.
  - Done: the tile's real hillshade, which lands with a short scale-in.
  - No lidar: a faint outline. Unread: an orange outline.
  - Candidates: a yellow dot at the find's real position in the tile, popping in when the tile lands. 60+ is larger and sends out a slow ring.
- Below: each area with a hairline bar and its state (scanning, waiting, done); the best three so far (score, size, area); a short legend.
- All motion stops under the system's reduce-motion setting.

It updates by itself. The page works the same for a single `scan_area` job (one area) and for a bulk survey (many).

## Goals

- See progress and finds as they happen, with no asking.
- Look calm: minimal, one accent, motion only where something is happening.
- Show the truth: real tile layout, real order, real pace, real hillshade, real candidate positions.

## Non-goals

- No phone view, no notifications, no picture in the chat (mockups 2 to 4). Possible later work.
- No changes to the scan engine, scores or tile order.
- No reviewing candidates on this page; `report.html` stays the review tool. Selecting a best-so-far row may later open its sheet; not in this build.

## Anti-goals

- Anything that leaves the Mac. No public address, no upload, no third-party scripts or fonts from the internet in the page (fonts fall back to system fonts if Geist is not installed).
- Anything that slows the scan. The page reads what the scan already saves.
- A busy, dashboard-of-cards look. The mockup's first version (boxed stat cards) was rejected in favour of the minimal one.
- Decorative motion that suggests work that is not happening (the mockup's sweep line was dropped for this reason).

## Constraints

- Privacy rules in `CLAUDE.md` hold. `docs/mcp.md` says the connector "has no web address. Only Claude Desktop on this Mac can use it." This design adds a server that only this Mac can reach; that line in the docs must be updated to say so.
- The connector speaks MCP over stdout, so all logs go to stderr.
- No new runtime dependency is needed: Node's `node:http` and the existing PNG encoder (`mcp/png.ts`) are enough.
- Tests first, suite green, `tsc` clean. No emojis.

## Approaches considered

1. **Local web server inside the connector (picked).** The connector already holds every job and survey in memory. A small `node:http` server bound to `127.0.0.1` serves the page, a progress feed and tile images. The page gets pushes as tiles finish, so motion is immediate. Cost: a new piece that listens on a port, kept to this Mac.
2. **A self-rewriting `live.html` in the survey folder.** The connector rewrites the page every few seconds and the page reloads itself. No server, but every reload restarts the animations and flickers, and a `file://` page cannot fetch updates. Rejected: it fails the calm look.
3. **A Tauri desktop app.** Native window, but a second app to build, sign and keep in step with the connector. Rejected as too much for a viewer.

## How it works (decided)

- **Server.** `mcp/live/server.ts`. Started lazily the first time it is asked for, not at connector start. Bound to `127.0.0.1` on a free port. A random token is made at start and must be in every URL, so other local users or pages cannot read it. Stops when the connector stops.
- **Tool.** `open_live_view` with an optional `survey_id` or `job_id` (default: the running survey or scan, else the most recent). Starts the server if needed and opens `http://127.0.0.1:<port>/live/<id>?t=<token>` with the existing `openFile`. It also returns the address in the chat. `index.html` gets a "Live view" link on running surveys and scans while the server is up.
- **Feed.** `GET /live/<id>/events` is Server-Sent Events. On connect it sends a full snapshot. Then it sends one small message per change: tile started, tile finished (state, candidates in that tile), area state change, pace and time left. Heartbeat every 15 s.
- **Hooks.** `JobManager` gets `onTile(fn)` (tile started and tile finished, with the tile's candidates) beside the existing `onStop`. `SurveyManager` relays area changes. A `started` event needs the runner to report when it picks a tile up.
- **Snapshot.** Per tile: index, area, core bounds in lng/lat (from `tilesOf`), state. Per candidate: position, score, size, area, look-alike. Totals, pace (`JobManager.pace`), time left, and areas. Survey totals come from `SurveyManager.counts`.
- **Tile images.** `GET /live/<id>/tile/<job>/<idx>.png` encodes the saved overview hillshade (`JobManager.overview`) with `encodePng`, cached in memory. Tiles with no overview stay plain.
- **Layout.** The page projects tile cores from lng/lat into one SVG or CSS grid scaled to fit the width. River strips keep their real shape.
- **Page.** One self-contained HTML string in `mcp/live/page.ts`, in the style of `reportHtml.ts`. No framework. Motion as in the mockup: breathe and scan line on active tiles, scale-in on landing, pop and ring on candidates, drifting contours, reduce-motion respected.
- **Controls.** Pause and Stop call the same code as `cancel_survey` and `resume_survey` (or `cancel_scan` and `resume_scan`) through `POST` with the token. Stop asks for confirmation on the page.
- **Reconnect.** If the feed drops (Claude Desktop closed), the page says "Connector stopped. Finds so far are kept." and retries every 10 s.

## Left to the builder

- Exact event shapes and file layout under `mcp/live/`.
- Whether the map is SVG or a CSS grid of positioned tiles (SVG likely simpler for lng/lat).
- Port choice (a free port is fine; a fixed fallback is optional).
- How the page shows a survey that is finished or stopped (likely the final state, no motion).
- Test approach: unit tests for the snapshot and events against a fake `TileRunner`, and one test that the server refuses a request without the token and is bound to `127.0.0.1`.

## Open with Colin

None blocking. Later candidates: phone counts-only view, notifications, picture in the chat.
