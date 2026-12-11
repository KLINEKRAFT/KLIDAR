# Earthworks reference data

Public, generalized reference profiles of 19 publicly interpreted Indigenous earthwork complexes, from Colin's "Earthworks complete handoff, version 02" (compiled 2026-12-11).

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
