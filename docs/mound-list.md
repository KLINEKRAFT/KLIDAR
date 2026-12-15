# The mound list

The mound list is a CSV file of publicly confirmed mounds that Colin imports once in Settings. Each row becomes a known site, so it shows as a pin on the map, opens in 3D from its sheet, and joins the Scan accuracy test.

**The file is never committed.** It holds mound positions, and `CLAUDE.md` rule 4 keeps those out of git, public parks included. Claude in the chat app makes it with the Mac connector and saves it under `~/Documents/KLIDAR Reports`. The connector writes nothing to Supabase.

Importing the same file again updates the rows that are already saved (matched on `ext_id`) and adds only new ones. A row with no engine result does not clear one already stored.

## Header

The first line of the file, exactly:

```
ext_id,name,kind,lat,lng,size_m,town,state,culture,period,source,source_url,is_test,engine_score,engine_version,notes
```

## Columns

- `ext_id`: `US-nnn:<suffix>` for a mound in a profiled park, where `US-nnn` is the park's id and the suffix is lower case letters, digits and hyphens (`US-001:example-a`). Any other unique id works for a mound outside the profiled parks. The sheet's View profile button matches on the `US-nnn` part.
  A mound at a park with no profile yet uses the `US-nnn` reserved for that park. Add the park's minimal profile (see `data/earthworks/README.md`) before the import, so the pin, the park's Mounds list and View profile all connect.
- `name`: the mound's published name or number.
- `kind`: one of `burial`, `platform`, `house`, `effigy`, `earthwork`, `other`.
- `lat`, `lng`: decimal degrees with 5 decimals, placed on the centre of the rise in the lidar.
- `size_m`: the longest dimension in metres. The 3D view sizes its box from it (1.6 times the size, from 150 m up to 600 m). Leave it empty when unknown and the box stays 150 m.
- `town`, `state`: shown on the sheet.
- `culture`, `period`: as the park or NPS publishes them.
- `source`, `source_url`: where the mound is published. Use a public `http` or `https` link.
- `is_test`: `true` to include the mound in the Scan accuracy test.
- `engine_score`: the engine's best score for the mound, 0 to 100. Empty when the engine missed it.
- `engine_version`: the engine version that gave that result. Always filled, so an empty score reads as "missed" and not as "never tested".
- `notes`: free text. Say "placed by eye" when the pin was placed on the hillshade and not taken from a scan.

## Example row

The values are made up and point to no real place.

```
US-001:example-a,Example Mound A,burial,12.34567,-98.76543,40,Exampleton,XX,Example culture,c. 1000 CE,Example park,https://example.org/mound-a,true,67,0.10.0,placed by eye
```

## Large earthworks

Anything wider than the 600 m box cap (long ridges, walls, enclosures) gets one row per part, not one row for the whole.
