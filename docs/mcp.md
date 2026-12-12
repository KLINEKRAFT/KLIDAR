# KLIDAR in Claude Desktop

KLIDAR has a local connector for Claude Desktop on the Mac. With it, Claude can run long area scans for you, look at the results and write a report with pictures. Everything runs on your Mac.

- It never reads or writes KLIDAR's database (your finds and known sites stay where they are).
- It has no web address. Only Claude Desktop on this Mac can use it.
- It reads public USGS lidar, stream, pond and well data for the area you ask about, the same as the app does.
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

- "Scan west -81.7657, south 29.1849, east -81.7142, north 29.2301 with KLIDAR and call it Ocala."
- "How is the Ocala scan going?"
- "Show me the top 5 possibilities."
- "Write the report with sheets for the top 10."

The tools:

| Tool | What it does |
| --- | --- |
| `scan_area` | Starts a background scan of a box (up to 3000 km2) and returns a job id and an estimate. |
| `scan_status` | Progress and the best possibilities so far; the overview map once it is done. |
| `list_jobs` | The scans saved on this Mac. |
| `list_candidates` | Possibilities best first, with score, position, size, look-alike and evidence. |
| `candidate_views` | Pictures of up to 6 possibilities: hillshade, openness and 0.25 m contours. |
| `write_report` | Saves `report.md`, `overview.png` and candidate sheets in the job folder. |
| `resume_scan` | Carries on with a stopped scan and retries tiles that could not be read. |
| `cancel_scan` | Stops a scan and keeps what it found. |

About 15 seconds per 2 km tile, several at a time: 25 km2 takes about a minute, a county a few hours. A scan keeps going while Claude Desktop is open (the chat does not have to wait) and picks up where it left off the next time Claude Desktop starts.

## Settings

Optional `env` entries in the config:

- `KLIDAR_REPORTS_DIR`: another folder for reports.
- `KLIDAR_CONCURRENCY`: how many tiles to scan at once (default: CPU cores minus one, at most 4).

## If something goes wrong

- KLIDAR does not appear: check the node path and the server path in the config, then restart Claude Desktop. Its log is in `~/Library/Logs/Claude/mcp-server-klidar.log`.
- Tiles "could not be read": the USGS lidar index sometimes times out. Ask Claude to resume the scan later; only the missing tiles run again.
