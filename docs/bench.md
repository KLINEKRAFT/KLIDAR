# Engine benchmark

A repeatable check of the scan engine against saved lidar. Use it before and after any change to scoring or look-alike checks, so a change is kept only when it lowers scores on ordinary ground without lowering them on labelled mounds.

## What it measures

- **Mounds kept:** how many labelled mounds the engine finds at each score cut-off (50, 60, 70, 80, 90). A possibility within 15 m of a label, or within the label's radius if that is larger, counts as finding it.
- **Background per km2:** how many possibilities at each cut-off turn up in areas marked as background.
- **Separation:** the chance that a labelled mound outscores a background possibility. 100% is perfect; 50% is no better than chance. A missed mound counts as a score of zero.
- **Background by kind:** under the summary, background possibilities per km2 at 50+ and 70+ for each kind of possibility (mound, platform, large, ridge, ring, group), so a new kind's false alarms are seen on their own. A run saved before kinds existed counts everything as a mound.

Background areas are assumed to hold no mounds. That is an assumption, not a fact: nobody has checked them on the ground. They measure how much the engine returns on ordinary ground, not proven false alarms.

## Privacy

The labels file and everything downloaded live in `bench/data/`, which git ignores, or in the folder named by `KLIDAR_BENCH_DIR`. Mound positions are never committed, including those of public parks. Only the scanned box is sent to the public lidar and look-alike services, exactly as a normal scan does.

## Labels file

`bench/data/labels.json`:

```json
{ "areas": [
  { "id": "park-a", "kind": "sites", "lat": 0, "lng": 0, "half_m": 700,
    "labels": [ { "name": "Mound 1", "lat": 0, "lng": 0, "radius_m": 12 } ] },
  { "id": "field-1", "kind": "background", "lat": 0, "lng": 0, "half_m": 900 }
] }
```

`half_m` is half the side of the square scanned, at most 1000. In a `sites` area, possibilities that match no label are reported as "other possibilities" and are not counted for or against the engine, since the area may hold mounds nobody labelled.

## Commands

```
npm run bench -- fetch              # download lidar and look-alike data once
npm run bench -- run before         # run the current engine, save as "before"
npm run bench -- run after          # after a change
npm run bench -- compare before after
npm run bench -- show before
```

`fetch` asks again for any look-alike lookup that failed, and `run` says when an area is being scored without one. Runs keep possibilities down to a score of 30, below the app's cut-offs, so a change that lowers scores still shows where they went.

## Speed and memory

`npm run bench -- measure` scans one fixed 2000 x 2000 m grid of made-up ground (gently rolling, with 200 cosine domes) and prints the time and the peak memory. It needs no labels or downloads. Run it three times and take the middle time. An engine change must stay within 1.25 times the previous version's time.

| Engine | Middle time | Peak memory |
| --- | --- | --- |
| 0.10.1 | 4456 ms | 354 MB |
| 0.11.0 | 4273 ms | 378 MB |

Times vary with the machine's load: compare versions run alternately in one session (0.10.1 read 4259 ms beside the 0.11.0 runs above).
