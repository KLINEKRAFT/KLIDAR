# Security and data integrity report

Code review only. No destructive tests were run, no production system was touched, and no credentials appear here.

## Findings

| ID | Severity | Summary |
| --- | --- | --- |
| KL-002 | P1 | `/api/proxy` can return attacker HTML from the app origin (shared S3 host on the allow-list, content-type passed through, redirects followed). The proxy is unused. |
| KL-012 | P2 | No Content-Security-Policy or other security headers in `vercel.json`. |
| KL-011 | P2 | Re-running the 20261211 migrations restores old function bodies, undoing the 20261212 fix (hard rule 6). |
| KL-033 | P3 | Imported known-site source links accept any URL scheme. |
| KL-034 | P3 | A crashing hunt tile is retried forever; hunt size is enforced only on the client. |
| KL-041 | P3 | The candidate "Maps" button hands exact coordinates to Apple Maps with no notice. |
| KL-048 | P4 | No size or type limit on the snapshot bucket; CSV guard misses tab and carriage return; recent tile URLs kept after sign-out; Google Fonts on every start. |

## Checked and found sound

- **Row-level security.** `known_sites`, `finds`, `find_sightings`, `find_snapshots`, `find_counters`, `hunts`, `hunt_tiles` and `hunt_candidates` all have owner-only policies. Child-table insert and update checks confirm the parent row belongs to the caller (hard rule 5). `hunt_worker` has no policies and its grants are revoked.
- **Storage.** The snapshot bucket is forced private; policies are scoped to the caller's folder; signed URLs last exactly 3,600 s.
- **Definer functions.** All four set `search_path = ''` with schema-qualified names.
- **`/api/hunt-work`.** Requires a bearer token, uses the publishable key only, never a service-role key; responses are `no-store`.
- **`/api/territories`, `/api/pointclouds`.** Fixed upstreams, validated numeric input, key kept server-side, the point rounded to about 100 m.
- **Cross-site scripting.** No `innerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function` anywhere. `el()` uses `textContent`. A script tag typed into search was shown as text.
- **Exports.** KML escapes markup; CSV quoting is correct; the privacy warning shows before export; delivery is local only.
- **Service worker.** Skips `/api/` and Supabase; caches only the shell, fonts and public terrain tiles.
- **Secrets.** None committed. `.gitignore` covers `.env*`.
- **Automatic sends.** No analytics, no reverse geocoding. Place search sends typed text only.

## Dependencies

`npm audit`: 2 critical and 1 moderate advisories, all in tinypool under Vitest (development only, not shipped). The fix is a breaking Vitest upgrade.

## Not verifiable from the repository

- Whether Vercel deployment protection is switched on.
- Whether Supabase email sign-ups are disabled. If they are open, KL-034 becomes an abuse path for anyone with the publishable key.
- Whether the live database matches the migration files.
- Live response headers.
