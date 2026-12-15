# Mound pins with 3D: design

2026-12-15. Approved by Colin on 2026-12-15. Plan: `docs/superpowers/plans/2026-12-15-mound-pins-3d.md`.

## Why

Colin has test-scanned about 20 confirmed public mound sites through the Mac connector. None of it shows in the phone app: the connector never touches the app's database, and the app's 19 site profiles are pinned at a rounded town-level point ("approximate municipal anchor; not archaeological coordinates" in `data/earthworks/sites.csv`). He wants to open the app, see a pin sitting on each real mound, and open that mound as a 3D point cloud. The aim (my reading, not yet confirmed by Colin) is a reference set of real mounds to train his eye and to see how the engine does against them.

## What Colin sees

- **On the map:** every confirmed public mound has its own pin, on the mound. At Spiro that means Craig Mound, Brown Mound and the others each get one, instead of one pin for the town.
- **Tap a pin:** the known-site sheet as today, with two additions: the engine line and the 3D button. The sketch shows the layout only; its values are placeholders.

```
KNOWN SITE
<mound name>
<lat>, <lng>
<kind> · <town>, <state> · <size> m across
Engine <version> · found · score <n>      (or: Engine <version> · missed)
[ 3D ]  [ View profile ]  [ Save ]  [ Delete ]
```

- **3D:** opens the existing point cloud page centred on the mound, with the box sized to the mound and the mound's name as the label. All the existing controls work (colour, exaggeration, slice, layers).
- **From a park profile** (`#/sites/<slug>`): when signed in and that park has mound pins, a "Mounds on the map" button that goes to the map fitted to them.

## Goals

- A pin on each confirmed public mound, placed on the rise in the lidar, not on a published point that may be tens of metres off.
- One tap from a pin to its 3D point cloud, framed to that mound.
- The engine's result for each mound visible on its sheet: found with a score, or missed. This is how the Mac test scans show up in the app.

## Non-goals

- Colin's own possibilities (Osage Hills, the river surveys). They stay on the Mac. Bringing them in is a separate decision.
- Saved point clouds for offline use. 3D still needs a connection.
- Importing whole Mac scan jobs or reports into the app.
- Every mound at every park. The first pass is the named or numbered mounds that the park publishes and that show in 1 m lidar.

## Anti-goals

- Mound positions in git. `CLAUDE.md` rule 4 and `docs/bench.md` both say known-site data and mound positions are never committed, public parks included. The repo is public.
- A pin for anything that is not a publicly confirmed mound.
- The connector writing to Supabase. It stays read-only towards the app.
- "Perfect" by invention. The cloud shows the USGS points as surveyed: no smoothing, no filled-in surface. Density differs by survey; the page already states the point count and year.
- Copy that encourages visiting, digging or sharing a location (rule 3).

## Constraints

- Privacy and RLS rules in `CLAUDE.md` hold. Rows live in `known_sites`, owner-only.
- Migrations must be safe to re-run and committed to `supabase/migrations/`.
- Accent fill only for the one primary action on a screen; the 3D button on the sheet is an outline button.
- Check at 390 x 844 at 2x. Tests first, suite green, `tsc` clean. No emojis.

## Approaches

1. **One `known_sites` row per mound, plus a 3D button on the known-site sheet (picked).** The table already holds exact coordinates, size, kind, source links and the test flag. The map already draws these rows (`src/map/knownLayer.ts`) and a tap already opens the sheet (`src/ui/siteSheet.ts`). The 3D page already opens for any spot. The build is small, the positions stay in Supabase, and the mounds join the existing Scan accuracy test for free. Cost: someone has to make the mound list.
2. **Import the Mac scan jobs into the app.** Brings the reports over as they are. Rejected: pins would sit where the engine saw something, so a mound the engine missed would have no pin; it needs a new import path from the Mac; and it drags thousands of non-mound possibilities along.
3. **Build the mounds into the public site profiles (`data/earthworks`) with saved clouds.** Works signed out and offline. Rejected: it commits mound positions to a public repo, against rule 4, and saved clouds are large.

Colin handed over how it gets built; approach 1 is my pick.

## How it works (decided)

### The app

- **3D from a known site.** `siteSheet.ts` gets a 3D button on a saved site. It sets `page: { name: 'points', lat, lng, label: <site name>, sizeM }`.
- **Box sized to the mound.** `page.points` gains an optional `sizeM`. It passes through `loadPoints` and the worker to `readPointsInBox`, which already takes `opts.sizeM` and already thins to `MAX_POINTS` (600,000). Box side = the site's `size_m` with a margin for the ground around it, never below the present 150 m and never above a cap (about 600 m; builder to confirm on the phone). With no `size_m` it stays 150 m.
- **Fixed-size leftovers.** The slice slider range and the info line in `src/pointcloud/page.ts` use the constant `BOX_M`; both must use the box actually read.
- **Engine result on the sheet.** Two nullable columns on `known_sites`: `engine_score` and `engine_version`. A version with no score means the engine missed it. They are filled when the list is made (from the Mac scans) and refreshed whenever Scan accuracy runs over the test sites in the app. The sheet shows the line only when a version is present. This line is my addition; Colin can cut it.
- **Link to the park profile.** The View profile button now needs `ext_id` to match `US-nnn` exactly. Mound rows use the park's id plus a suffix (for example `US-001:craig`), and the button matches on the park prefix.
- **Import updates instead of duplicating.** The Settings import (`parseImport` in `src/data/importSites.ts`) has no handling for repeats today. Importing a row whose `ext_id` already exists updates that row. The importer also accepts the two engine columns.
- **Profile button.** The site profile page shows "Mounds on the map" when signed in and rows with that park's prefix exist.

### The mound list (data, not code)

- **Parks, 24 in all:**
  - Test-scanned and profiled (14): Spiro, Plum Bayou, Cahokia, Poverty Point, Moundville, Etowah, Ocmulgee, Newark, Mound City Group, Serpent Mound, Pinson, Angel, Emerald, Effigy Mounds.
  - Test-scanned, no profile (5): Kolomoki, Winterville, Fort Ancient, Grave Creek, Man Mound.
  - Profiled, not yet scanned (5): Parkin, Hopewell Mound Group, Wickliffe, Grand Village of the Natchez, Aztalan. These need a Mac scan first.
- **Which mounds:** the named or numbered mounds each park publishes (park, NPS or state sources) that show in 1 m lidar. My estimate is about 100 pins; the count is not known until the list is made.
- **Where the pin goes:** start from the published location, then move it to the centre of the rise in the lidar. Where the Mac scan found the mound, use that possibility's centre, size and score. Where the engine missed it, place it by eye on the hillshade and say so in the notes.
- **Per row:** name, kind, lat and lng to 5 decimals, `precision_m` 15, `size_m`, town, state, `ext_id`, a public source link, `is_test` true, the engine score and version.
- **Large earthworks:** anything wider than the box cap (Poverty Point's ridges, Fort Ancient's walls, the Newark circles, the Serpent) gets pins on its parts rather than one pin for the whole.
- **How it gets in:** Claude in the chat app makes the list with the Mac connector and saves it as a CSV in `~/Documents/KLIDAR Reports` on the Mac. Colin imports it once in Settings. Nothing is committed and the connector writes nothing to Supabase.

## Left to the builder

- The exact margin and cap for the box, and whether very large boxes need a lower point budget on the phone.
- The `ext_id` suffix format.
- Whether the engine line also appears on the map pin (a small found or missed mark) or only on the sheet.
- What to do with any existing town-level `known_sites` rows for these parks. I could not read the table from the chat app, so its current contents are unknown; check before the import.
- Tests: the 3D button opens the points page with the right spot and size; the box clamp; the slice range follows the box; the import updates on a repeated `ext_id` and reads the engine columns; the profile button matches on the park prefix; the engine line is hidden when there is no version.

## Open with Colin

None blocking. Later candidates: saved clouds for offline, every mound at Cahokia and Effigy Mounds, and whether his own possibilities should ever come into the app.
