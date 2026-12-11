# KLIDAR Notebook Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save candidates as private finds, recognise them in later scans with a sighting history, capture map snapshots for each find, and export the list with its snapshots.

**Architecture:** Three Supabase tables and one private Storage bucket behind owner-only RLS, reached through a `FindsService` that screens take as a parameter (fakeable, like `SitesService`). Pure modules do the matching (`src/notebook/match.ts`), snapshot stamping (`src/notebook/snapshot.ts`) and export building (`src/notebook/export.ts`); UI is a find sheet, a notebook page and a map layer.

**Tech Stack:** existing (Vite 6, TS 5.9, MapLibre 5, Vitest + jsdom, supabase-js 2), plus `fflate` for ZIP/KMZ.

**Spec:** `docs/superpowers/specs/2026-12-11-klidar-notebook-design.md` (and `2026-12-11-klidar-design.md`).

## Global Constraints

- Owner-only RLS on every table; the bucket is private and each user writes only under `<auth.uid()>/`.
- Snapshots are read through signed URLs that expire (1 hour); never public URLs.
- Statuses exactly: `new`, `promising`, `unsure`, `ruled_out` (labels New, Promising, Unsure, Ruled out).
- Find numbers `N-01`, `N-02`, ... per owner, never reused.
- Match radius: `max(15, diameter_m / 2)` metres from the find's centre.
- Privacy warning before every export; no automatic sending.
- No emojis; tap targets at least 44 px; Geist / Geist Mono; existing chamfered panel style.
- Commits: author "Colin Kline" <colin.ikline@gmail.com>, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`, branch `design/notebook`.

## Review Focus

1. A rescan where two candidates fall inside one find's radius: only the closest is matched; the other stays a new candidate.
2. A find outside the scanned window must not be marked "not found in latest scan".
3. Signed out or Supabase down: Save and Snapshot say so; scanning still works; no unhandled rejections.
4. Snapshot capture when terrain tiles are still loading: wait for the map to be idle (or 5 s) before reading the canvas.
5. Deleting a find removes its snapshot files from the bucket as well as its rows.

---

### Task 1: Database, storage and the finds service

**Files:** Create `supabase/migrations/20261211_notebook.sql`, `src/notebook/types.ts`, `src/notebook/service.ts`. Test `tests/notebook/service.test.ts`.

**Interfaces:**
- SQL: tables `finds` (id uuid pk, owner uuid default auth.uid(), seq int, lat, lng, outline jsonb, score int, height_m real, diameter_m real, evidence jsonb, alt text, status text check in the four, confidence smallint check 1..5 null, notes text, first_seen, last_seen timestamptz, last_scan_missing bool default false, created_at, updated_at; unique (owner, seq)); `find_sightings` (id, owner, find_id fk cascade, seen_at, score, height_m, diameter_m, engine_version text); `find_snapshots` (id, owner, find_id fk cascade, path text, view text, width int, height int, taken_at, caption text). RLS owner-only per verb on all three. Bucket `find-snapshots` (private) with storage.objects policies: select/insert/delete where `bucket_id = 'find-snapshots' and (storage.foldername(name))[1] = auth.uid()::text`. A `next_find_seq()` SQL function returning the owner's max seq + 1.
- Types: `Find`, `FindStatus`, `Sighting`, `Snapshot`, `NewFind` (from a `Candidate`).
- `FindsService` { list(): Result<Find[]>; sightings(findId): Result<Sighting[]>; save(c: Candidate, engine: string): Result<Find>; addSightings(rows): Result<null>; update(id, patch): Result<Find>; markMissing(ids: string[], missing: boolean): Result<null>; remove(id): Result<null> (deletes snapshot files then the row); snapshots(findId): Result<(Snapshot & { url: string })[]>; addSnapshot(findId, blob, meta): Result<Snapshot> }. `createFindsService(client)`; `Result` reused from `src/data/knownSites.ts`.
- `ENGINE_VERSION` constant exported from `src/scan/pipeline.ts` (string, bump when weights change).

- [ ] **Step 1:** Tests with a fake client: signed out returns `signed-out` without calling `from`/`storage`; `save` sends `number` from `next_find_seq` and the candidate's fields with status `new`; `remove` calls storage remove with the find's snapshot paths before deleting the row; `addSnapshot` uploads to `<uid>/<findId>/<timestamp>.jpg` and inserts a row; `snapshots` returns signed URLs.
- [ ] **Step 2:** Run `npx vitest run tests/notebook/service.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 2: Matching scans to saved finds

**Files:** Create `src/notebook/match.ts`. Test `tests/notebook/match.test.ts`.

**Interfaces:**
- `matchScan(cands: Candidate[], finds: Find[], window: [w,s,e,n]): { matches: Map<string /*candidate id*/, Find>; missing: Find[]; seen: Find[] }` — greedy nearest first; each find matches at most one candidate and vice versa; `missing` = finds inside the window with no match; finds outside the window are untouched. Distances in metres (local equirectangular).

- [ ] **Step 1:** Tests: one candidate on a find matches; two candidates in one radius, the nearer wins; a find outside the window is neither seen nor missing; a find inside with no candidate is missing; a 14 m offset matches a 10 m find (15 m floor), 20 m does not.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 3: Save, "Saved" cards and sightings after each scan

**Files:** Modify `src/state/store.ts` (add `finds: Find[]`, `showFinds: boolean`, `findId: string | null`, sheet `'find'`, page `{ name: 'notebook' }`), `src/ui/dock.ts`, `src/ui/scanPanel.ts`, `src/main.ts`. Create `src/notebook/sync.ts`. Tests `tests/notebook/save.test.ts`.

**Interfaces:**
- `Candidate` gains `findId?: string` and `findNumber?: string`.
- `refreshFinds(store, svc)`; `afterScan(store, svc, cands, window)` applies `matchScan`, tags candidates, writes sightings for matches, sets/clears `last_scan_missing`, and refreshes.
- Dock card: unsaved shows Save; saved shows "Saved · N-07" and opens the find sheet. Save calls `svc.save`, tags the card, toasts "Saved as N-07". Signed out: toast "Sign in from Settings to save finds".

- [ ] **Step 1:** Tests with a fake `FindsService`: Save creates a find and the card shows "Saved · N-01"; a scan whose candidate lands on a saved find tags it and calls `addSightings` once; a saved find in the window with no match is marked missing; signed out shows the toast and no call.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; `runScan` calls an `onResults` hook that `main.ts` wires to `afterScan`.
- [ ] **Step 4:** Run the suite. Expected: PASS. Commit.

### Task 4: Snapshots

**Files:** Create `src/notebook/snapshot.ts`. Modify `src/map/map.ts` (`preserveDrawingBuffer: true` via `canvasContextAttributes`). Test `tests/notebook/snapshot.test.ts`.

**Interfaces:**
- `stampLines(f: Find, view: string, when: Date): string[]` → `['N-07 · 82', '35.31402 N  94.56460 W', 'RELIEF 15 M · 2026-12-11']`.
- `composeSnapshot(src: CanvasImageSource, size: {w,h}, overlay: { outline: [number,number][] /* screen px */; reticle: [number,number]; scaleBar: { px: number; label: string } }, lines: string[], make = (w,h) => document.createElement('canvas')): Promise<Blob>` draws terrain, outline, reticle, scale bar, stamp; JPEG 0.85.
- `captureFind(map, find, store, svc)`: flies to the find if needed, waits for `idle` (max 5 s), projects outline to screen px, composes, uploads with `svc.addSnapshot`, toasts "Snapshot saved".

- [ ] **Step 1:** Tests: `stampLines` exact output; `composeSnapshot` with a fake canvas factory records the draw calls (image, outline path, stamp text) and returns the blob from `toBlob`; `captureFind` waits for idle then uploads once; upload failure toasts "Snapshot not saved. Try again." with no unhandled rejection.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS. Commit.

### Task 5: Find sheet, notebook page and map layer

**Files:** Create `src/notebook/findSheet.ts`, `src/notebook/notebookPage.ts`, `src/notebook/findsLayer.ts`. Modify `src/ui/settings.ts` (menu entry "Notebook"), `src/ui/layersSheet.ts` (Saved finds show/hide), `src/sites/router.ts` (`#/notebook`), `src/styles/base.css`, `src/main.ts`. Tests `tests/notebook/ui.test.ts`.

**Interfaces:**
- Find sheet: number, score, sighting line (dates and scores), measurements, evidence, look-alike, status segment, confidence 1–5 segment, notes (saved on blur), snapshot strip (tap opens the existing lightbox), Snapshot, Fly to, Delete (confirm in-sheet, not a browser dialog).
- Notebook page: count, sort (Score, Newest), status filter, rows with number, score, status, confidence, last seen, thumbnail, "Not found in latest scan" flag; Export button; empty state "No saved finds yet. Scan, then tap Save on a candidate."
- Map layer: filled accent squares tagged `N-07`; tap opens the find sheet.

- [ ] **Step 1:** Tests: status and confidence changes call `update`; notes save on blur; Delete asks once, then calls `remove`; notebook sorts and filters; empty state; missing flag shown; `#/notebook` routes; Layers toggles `showFinds`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the suite. Expected: PASS. Commit.

### Task 6: Exports

**Files:** Create `src/notebook/export.ts`, `src/notebook/exportSheet.ts`. Modify `package.json` (`fflate`). Test `tests/notebook/export.test.ts`.

**Interfaces:**
- `findsCsv(finds): string` (number, status, confidence, score, lat, lng, height_m, diameter_m, alt, first_seen, last_seen, notes; RFC 4180 quoting).
- `findsGeoJson(finds): FeatureCollection` (polygon outline when present, else point).
- `findsKml(finds, snapshotNames: Map<findId, string[]>): string` (placemark per find, description with fields and `<img src="files/...">`).
- `buildKmz(finds, snaps: { findId; name; bytes }[]): Uint8Array`; `buildZip(...)`: CSV, GeoJSON, `snapshots/N-07-1.jpg`...
- Export sheet: privacy warning text, two buttons (Google Earth KMZ, ZIP), downloads via a blob link or `navigator.share` with files when available.

- [ ] **Step 1:** Tests: CSV quoting of commas, quotes and newlines; GeoJSON geometry types; KML escapes `&<>`; KMZ and ZIP unzip (fflate `unzipSync`) to the expected file names; the export sheet shows the warning before the buttons.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run the suite and `npm run build`; preview at 390 x 844 and screenshot the notebook page and a snapshot taken over Spiro (live Supabase is needed for saving, so the find sheet is checked in tests and by Colin on the preview). Commit and push.
