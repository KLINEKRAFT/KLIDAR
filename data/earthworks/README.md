# Earthworks reference data

Public, generalized reference profiles of 20 publicly interpreted Indigenous earthwork complexes, from Colin's "Earthworks complete handoff, version 02" (compiled 2026-12-11), plus minimal profiles added since (Kolomoki, `US-020`).

| File | Source in the handoff | Use |
| --- | --- | --- |
| `site_profiles.json` | `data/indigenous_earthworks_site_profiles.json` | Canonical profiles, joined on `site_id` |
| `sites.geojson` | `data/indigenous_earthworks_sites.geojson` | Generalized map markers (municipal anchors, 0.1 degree) |
| `sites.csv` | `data/indigenous_earthworks_sites.csv` | Tabular registry, checked against the GeoJSON |
| `lidar_research.csv` | `data/indigenous_earthworks_lidar_research.csv` | Five LiDAR research records |
| `related_research.json` | `data/related_research.json` | Non-LiDAR research (Spiro geophysics) |
| `media_results.json` | `media/output/media-results.json` | Downloaded image metadata |
| `media_review.json` | written in this repo | Editorial and licence decision per image |
| `historical_collections.json` | `research/indigenous_earthworks_research.docx` | Historical source collections and stewardship links |

Rules: coordinates stay generalized; empty values mean not cataloged; only images marked `approved` in `media_review.json` are copied to `public/site-media/` and shown. These are public reference profiles and are separate from Colin's private known-sites list in Supabase.

## Minimal profiles

A park added by the mound research gets a minimal profile so it appears in Earthworks and its mound pins connect. These fields are the whole requirement, in the existing shape (no new file):

- `site_profiles.json`: `site_id`, `slug`, `name`, `location` (`locality`, `state`, `country`, `precision`), `classification`, `culture`, `occupation_period`, one or two `sources` (`source_id`, `title`, `url`, `category`), and empty `timeline`, `lidar_research`, `media.candidates` and `source_ids_for_overview`. Bump `record_count`.
- `sites.geojson`: one feature with the same id. The marker is the nearest town rounded to 0.1 degree, never the earthworks.
- `sites.csv`: one row with the same id and the same town-level latitude and longitude.

Ids continue from `US-020`. One park touches those three files and the counts in `tests/sites/registry.test.ts`, `tests/sites/map.test.ts` and `tests/sites/pages.test.ts`. `tests/sites/minimalProfile.ts` pins the shape with a made-up park.
