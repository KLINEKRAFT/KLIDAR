# KLIDAR: notes for Claude Code

KLIDAR is a phone-first web app that Colin Kline uses on his own to look for possible Native American mounds and earthworks in 1 m lidar. It is saved to his iPhone home screen and is not a public product.

The plan for the remaining work is in `docs/ROADMAP.md`. The full designs are in `docs/superpowers/specs/`.

## Stack

- Vite 6, TypeScript 5.9 with no framework (plain DOM through `src/ui/dom.ts` `el()`), MapLibre GL 5, geotiff.js, proj4, and fflate.
- Supabase (supabase-js 2) handles auth (email and password, inside the app), the `known_sites`, `finds`, `find_sightings` and `find_snapshots` tables, and the private storage bucket `find-snapshots`.
- Vercel hosts static `dist/` plus the `api/` functions (`territories`, `pointclouds`, `hunt-work`). There is no general proxy: the old `/api/proxy` was removed as a security risk, so add a narrow function per service if one is ever needed. `vercel.json` sets the security headers and the content security policy.
- Tests run on Vitest 3 with jsdom. `npm test` runs the suite and `npm run build` runs tsc first, then Vite.

## IDs

| Item | Value |
| --- | --- |
| GitHub | KLINEKRAFT/KLIDAR (default branch `main`) |
| Vercel project | `klidar`, prj_KK2JB7Gh6RNhKCIyO3z4xJbKuG58, team team_szwMCKX3rfvg22sqPrf9bX6z |
| Supabase project ref | tbmanlryzjvxzybzzhxr |
| Vercel env | VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (the publishable key) |

Never paste or commit the Supabase secret or service-role key.

## Hard rules

1. **Privacy.** Candidate, find and site locations are never published or shared automatically:
   - no share links and no public URLs;
   - preview and per-deployment addresses stay behind Vercel deployment protection (Standard Protection). The production address is open, so every find, site, hunt and snapshot must stay behind the Supabase sign-in, and nothing private may be built into the app itself;
   - the snapshot bucket stays private, with signed URLs that last at most 1 hour;
   - nothing is sent anywhere automatically.
2. **Wording.** Copy is free: it may say "mound" or "candidate". Colin removed the in-app notices on 2026-12-15 (first-launch screen, field notice, export warning, law and "possibility" banners). The scan engine's own evidence text is unchanged.
3. **Law.** The Oklahoma Burial Desecration Law (21 O.S. 1168), the Antiquities Law (53 O.S. 361) and ARPA still apply. The Laws and reporting sheet in Settings is a reference Colin opens himself; it never gates or interrupts. The app never encourages digging, visiting a site or sharing a location.
4. **Data in git.** Known-site data is never committed. Only the public fixtures in `data/earthworks` are.
5. **RLS.** Every table is owner-only. A child table's insert/update check also confirms that the parent row belongs to the caller.
6. **Migrations.** Migrations go in `supabase/migrations/` and must be safe to re-run (`if not exists`, drop-then-create policies).
7. **No emojis** anywhere, in the UI or in commit messages.
8. **Merging.** Open a PR for each milestone. Merge only when Colin explicitly says so.
9. **Commits.** Author `Colin Kline <colin.ikline@gmail.com>`, with the trailer `Co-Authored-By: Claude <noreply@anthropic.com>`.

## How to build

- Write the failing test first, then make it pass. Keep the suite green and `tsc` clean before every commit.
- Screens take a service parameter (for example `FindsService`) so tests can pass a fake. Follow `tests/notebook/fakeFinds.ts` and `fakeClient.ts`.
- Services never throw: they return `Result<T> = { data } | { error }`, where the error is `'signed-out'`, `'offline'` or a database message.
- Check every UI change in a 390 x 844 viewport at 2x before calling it done.
- Heavy computation runs in the scan Web Worker (`src/scan/worker.ts`), never on the main thread.

## Mac connector (`mcp/`)

- Since survey folders (PR 68, 2026-12-15), a survey's area scans live in `surveys/<id>/areas/` inside the reports folder, and the connector moves older ones there at start. A connector branch cut before that change must not be run against Colin's reports folder until it is rebased on `main`: an older build would not find the area scans, and resuming a survey there would scan its areas again. Rebase any older connector branch on `main` before building or testing it on the Mac, and say so when handing over.

## Look and feel

- **Theme:** Gunmetal by default (bg #0B0F14, panels #0E131A at 90%, text #E6ECF3, accent #D9E8FF). The other schemes are listed in `src/theme/themes.ts`.
- **Panels:** chamfered corners with no blur, no rounded corners and no bevel. Cuts are 9 px on cards and buttons and 5 px on chips.
- **Accent:** a solid fill, used only for the one primary action on a screen. Everything else gets a hairline outline.
- **Data colours:** orange #FF8C3C marks raised ground in report views (points, surface and the local relief panel); blue #4A90D9 marks lower ground. In the app, orange is a data colour only, never a UI accent.
- **Reports and showcases (KLSS look, approved by Colin 2026-12-15):** the scan report, survey report and showcase follow the Osage Hills deck. Orange #FF8C3C is a second accent there, for mono eyebrow labels, FAIL marks, the strong-score tile and the hot funnel bar; ice #D9E8FF stays the accent for the primary action. Stat tiles carry a 6 px top rule, numbers are large Geist Mono and may count up once, funnel bars grow, and the showcase cover has a sweep line. All motion stops under reduce-motion. This applies to `mcp/report/` pages only, not the app.
- **KLSS wording:** reports use the KLINEKRAFT Lidar Survey System (`mcp/klss.ts`): KLS-YYYY-NNNN scan and KLS-YYYY-NNN survey numbers, KLA-YY-NNNN-RR pick numbers, form codes, Diagnostic Criteria, Alternative Interpretations and Class A to D. Criterion thresholds and class rules are provisional until the score fixes design (D1) settles them.
- **Type:** Geist for words, and Geist Mono for every number, coordinate and small-caps label.
- **Not wanted:** an onX-meets-tactical feel is the target. Paper or field-notebook styling and generic "AI" UI are out.
- **Layout:** the map is always home. There is no tab bar. Sheets slide up from the bottom.
