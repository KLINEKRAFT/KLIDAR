# KLIDAR endpoint tests

Run 2026-12-11 with Origin https://klidar.vercel.app.

| Endpoint | GET + CORS | Preflight with Range | Range request | Note |
| --- | --- | --- | --- | --- |
| 3DEP ImageServer | 200; ACAO: * | 200; allow-headers: Content-Type, X-Esri-Authorization, Authorization | 200 |  |
| S1M bucket listing (prd-tnm) | 200; ACAO: * | 200; allow-headers: range | 200 |  |
| USGS 1/3 arc-second COG (Tulsa) | 200; ACAO: * | 200; allow-headers: range | 206 (partial) |  |
| usgs-lidar-public EPT index | 200; ACAO: * | 403; allow-headers: none | 200 |  |
| NRCan HRDEM 1 m mosaic COG | 200; ACAO: * | 200; allow-headers: range | 206 (partial) |  |
| NHDPlus HR | 200; ACAO: * | 200; allow-headers: Content-Type, X-Esri-Authorization, Authorization | 200 |  |
| NAIP (APFO) | 503; ACAO: none | 503; allow-headers: none | 503 |  |
| NAIP (new FPAC host) | 200; ACAO: https://klidar.vercel.app | 200; allow-headers: none | 200 |  |
| SSURGO WMS | 200; ACAO: * | 400; allow-headers: Content-Type | 200 |  |
| Native Land territories | skipped | skipped | skipped | No NATIVE_LAND_KEY set |

## Coverage checks (manual, same day)

- **S1M over Oklahoma:** no tiles yet over Tulsa (Albers x 1 km, y 1456 km), Osage (x -30, y 1514) or Le Flore (x 124, y 1362) counties. The bucket uses NAD83(2011) Conus Albers (EPSG:6350), 10 km tiles named by the upper-left corner in km (`n1500e1400` = x 1,400,000, y 1,500,000); no tiles exist west of x = 0 anywhere.
- **3DEP 1 m project DEMs do cover the area:** `StagedProducts/Elevation/1m/Projects/OK_Statewide_D22/TIFF/USGS_1M_<utm zone>_x<easting/10km>y<northing/10km>_OK_Statewide_D22.tif` (also `OK_3County_2017`, `OK_Craig_Nowata_2015`, the Woodward 2016 blocks and others). Range GET returns 206 with `Access-Control-Allow-Origin: *`.
- **Native Land:** not tested; needs a free API key in `NATIVE_LAND_KEY`.

## What this means

- Map tiles: call the 3DEP ImageServer directly from the phone (CORS `*`, simple GET, no preflight needed).
- Scan elevation (next plan): read 1 m project DEM COGs directly from prd-tnm by range request; use S1M where it exists; ImageServer `exportImage` F32 as the last fallback.
- Canada: HRDEM mosaic COGs are directly readable (CORS and Range preflight both pass).
- Point clouds: the EPT bucket answers GET with CORS but refuses a preflight on the bucket root; test one real `ept.json` and data file before the 3D plan, otherwise proxy.
- NAIP: the old APFO host returned 503; use the new FPAC host (it echoes our origin).
- Soils WMS: plain GET works with CORS; no Range needed.
